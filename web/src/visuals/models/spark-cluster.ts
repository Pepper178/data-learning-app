// One query with a shuffle on a small Spark cluster: the driver hands tasks to the cores of
// two executors, map tasks write shuffle files on the local disk of their executor, reduce
// tasks fetch their partitions from all of those files. Checked against Spark 4.3:
// https://spark.apache.org/docs/latest/cluster-overview.html,
// https://spark.apache.org/docs/latest/sql-performance-tuning.html (AQE), and in the source
// core/src/main/scala/org/apache/spark/scheduler/DAGScheduler.scala (a lost executor's map
// output is computed again; a reduce task that misses it fails with FetchFailed).
//
// Simplified on purpose:
// - Tasks run in rounds: all running tasks finish in one step. Real cores take the next task
//   as soon as they are free.
// - Every shuffle file has an index file beside it; it is left out.
// - Without an external shuffle service, which is the default.
// - One row stands for many: a row has a size, so 16 rows can be 320 MB or 16 GB.
import type { Machine, Outcome } from '../kit/sim'

import { coalesce, mergeTarget } from './spark-aqe'
import { partitionOf, type Key } from './spark-hash'

export const EXECUTORS = ['Executor 1', 'Executor 2'] as const
export type ExecutorName = (typeof EXECUTORS)[number]
/** The one that can be lost. */
export const LOST: ExecutorName = 'Executor 2'
export const CORES_EACH = 2
export const CORES = EXECUTORS.length * CORES_EACH

export interface ClusterConfig {
  /** The keys in each input partition; one map task reads one partition. */
  input: readonly (readonly Key[])[]
  /** spark.sql.shuffle.partitions */
  partitions: number
  aqe: boolean
  /** Data one row stands for. */
  rowMb: number
  /** What one task can hold in memory before it spills. */
  taskMemoryMb: number
  /** Map tasks aggregate first, so they write one record per key. */
  combine?: boolean
  /** Ask for a prediction before the reduce tasks are planned. */
  ask?: boolean
}

export interface Task {
  id: string
  kind: 'map' | 'reduce'
  /** The input partition of a map task, or the shuffle partitions a reduce task reads. */
  reads: readonly number[]
  status: 'waiting' | 'running' | 'done'
  /** Where it runs, or ran last. */
  on: ExecutorName | null
  core: number
  /** How often it was started. */
  attempts: number
}

export interface ShuffleFile {
  map: number
  on: ExecutorName
}

export interface ClusterState {
  alive: readonly ExecutorName[]
  tasks: readonly Task[]
  files: readonly ShuffleFile[]
  /** True once the driver has planned the reduce stage. */
  planned: boolean
  /** Rounds of reduce tasks so far. */
  waves: number
  /** undefined: not answered; null: skipped. */
  prediction?: string | null
}

export type ClusterEvent =
  | { type: 'launch' }
  | { type: 'finish' }
  | { type: 'plan' }
  | { type: 'lose' }
  | { type: 'join' }
  | { type: 'predict'; value: string | null }

export function formatMb(mb: number): string {
  if (mb > 0 && mb < 1) return `${Math.round(mb * 1_024)} KB`
  return mb >= 1_024 ? `${Number((mb / 1_024).toFixed(1))} GB` : `${Math.round(mb)} MB`
}
export const list = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** "p3", or "p3 to p5" for neighbouring partitions. */
export const range = (parts: readonly number[]) =>
  parts.length < 2 ? `p${parts[0] ?? 0}` : `p${parts[0]} to p${parts.at(-1)}`

/** What map task `map` writes: its keys grouped by partition, empty groups left out. */
export function blocks(c: ClusterConfig, map: number): { partition: number; keys: Key[] }[] {
  const keys = c.input[map] ?? []
  const groups = new Map<number, Key[]>()
  for (const key of c.combine ? new Set(keys) : keys) {
    const p = partitionOf(key, c.partitions)
    groups.set(p, [...(groups.get(p) ?? []), key])
  }
  return [...groups]
    .toSorted(([a], [b]) => a - b)
    .map(([partition, ks]) => ({ partition, keys: ks }))
}

/** The size of every shuffle partition, summed over the map tasks. */
export function partitionSizes(c: ClusterConfig): number[] {
  const rows = Array.from({ length: c.partitions }, () => 0)
  c.input.forEach((_, map) => {
    for (const b of blocks(c, map)) rows[b.partition] = (rows[b.partition] ?? 0) + b.keys.length
  })
  return rows.map((n) => n * c.rowMb)
}

export function taskMb(c: ClusterConfig, t: Task): number {
  if (t.kind === 'map') return (c.input[t.reads[0] ?? 0]?.length ?? 0) * c.rowMb
  const sizes = partitionSizes(c)
  return t.reads.reduce((mb, p) => mb + (sizes[p] ?? 0), 0)
}

export function reducePlan(c: ClusterConfig): number[][] {
  return c.aqe
    ? coalesce(partitionSizes(c), CORES)
    : Array.from({ length: c.partitions }, (_, p) => [p])
}

export const reduces = (s: ClusterState) => s.tasks.filter((t) => t.kind === 'reduce')
export const running = (s: ClusterState) => s.tasks.filter((t) => t.status === 'running')
/** Waiting tasks that may start: reduce tasks only once every shuffle file is there. */
export function ready(s: ClusterState): Task[] {
  const waiting = s.tasks.filter((t) => t.status === 'waiting')
  const maps = waiting.filter((t) => t.kind === 'map')
  return maps.length > 0 ? maps : waiting
}
export const spills = (c: ClusterConfig, t: Task) =>
  t.kind === 'reduce' && taskMb(c, t) > c.taskMemoryMb

type Step = Outcome<ClusterState> | null

function newTask(kind: Task['kind'], index: number, reads: readonly number[]): Task {
  const id = `${kind} ${index}`
  return { id, kind, reads, status: 'waiting', on: null, core: 0, attempts: 0 }
}

function launch(s: ClusterState): Step {
  if (running(s).length > 0) return null
  // Executors in turn, so a short stage uses both.
  const slots = Array.from({ length: CORES_EACH }, (_, core) =>
    s.alive.map((on) => ({ on, core })),
  ).flat()
  const next = ready(s).slice(0, slots.length)
  const kind = next[0]?.kind
  if (!kind) return null
  const placed = new Map(next.map((t, i) => [t.id, slots[i]]))
  const left = ready(s).length - next.length
  const again = kind === 'map' && next.some((t) => t.attempts > 0)
  return {
    state: {
      ...s,
      waves: s.waves + (kind === 'reduce' ? 1 : 0),
      tasks: s.tasks.map((t) => {
        const slot = placed.get(t.id)
        return slot ? { ...t, ...slot, status: 'running', attempts: t.attempts + 1 } : t
      }),
    },
    note:
      `The driver sends ${list(next.map((t) => t.id))} to free cores, one task per core. ` +
      (left > 0 ? `${left} more must wait for a core. ` : '') +
      (kind === 'reduce'
        ? 'Each one fetches its partitions from the shuffle files of every map task.'
        : again
          ? 'This work is done twice, but only for the map output that was lost.'
          : 'Each one reads its own input partition.'),
  }
}

function finish(c: ClusterConfig, s: ClusterState): Step {
  const now = running(s)
  const kind = now[0]?.kind
  if (!kind) return null
  const ids = new Set(now.map((t) => t.id))
  const state: ClusterState = {
    ...s,
    tasks: s.tasks.map((t) => (ids.has(t.id) ? { ...t, status: 'done' } : t)),
    files:
      kind === 'map'
        ? [...s.files, ...now.flatMap((t) => (t.on ? [{ map: t.reads[0] ?? 0, on: t.on }] : []))]
        : s.files,
  }
  if (kind === 'map')
    return {
      state,
      note: `For every ${c.combine ? 'key' : 'row'}, hash(key) mod ${c.partitions} gives its partition. Each map task writes one shuffle file, grouped by partition, to the local disk of its executor.`,
    }
  const over = now.filter((t) => spills(c, t)).length
  const left = state.tasks.filter((t) => t.status !== 'done').length
  return {
    state,
    note:
      (over > 0
        ? `${plural(over, 'task')} had more data than the ${formatMb(c.taskMemoryMb)} of memory a task gets here, and spilled to disk: slow, but done. `
        : `${plural(now.length, 'reduce task')} finished in memory. `) +
      (left > 0
        ? `${left} still to run.`
        : `The stage is done after ${plural(s.waves, 'wave')} of tasks.`),
  }
}

function plan(c: ClusterConfig, s: ClusterState): Step {
  if (s.planned || s.files.length < c.input.length) return null
  const groups = reducePlan(c)
  const n = c.partitions
  const target = formatMb(mergeTarget(partitionSizes(c), CORES))
  return {
    state: {
      ...s,
      planned: true,
      tasks: [...s.tasks, ...groups.map((reads, i) => newTask('reduce', i, reads))],
    },
    note: !c.aqe
      ? `The map stage is complete. AQE is off, so the driver makes one reduce task per shuffle partition: ${n}, whatever their size.`
      : groups.length < n
        ? `The map stage is complete, so the size of every partition is known. AQE merges neighbours up to ${target}: ${n} partitions become ${plural(groups.length, 'reduce task')}.`
        : `The map stage is complete, so the size of every partition is known. AQE merges up to ${target}, and no two of the ${n} partitions fit in that. It does not split them either.`,
  }
}

function lose(s: ClusterState): Step {
  if (!s.alive.includes(LOST)) return null
  const open = !s.planned || s.tasks.some((t) => t.status !== 'done')
  const rerun = open ? s.files.filter((f) => f.on === LOST).map((f) => f.map) : []
  const fetching = rerun.length > 0 && running(s).some((t) => t.kind === 'reduce')
  const stopped = running(s)
    .filter((t) => t.on === LOST || fetching)
    .map((t) => t.id)
  return {
    state: {
      ...s,
      alive: s.alive.filter((e) => e !== LOST),
      files: s.files.filter((f) => f.on !== LOST),
      tasks: s.tasks.map((t) =>
        stopped.includes(t.id) || (t.kind === 'map' && rerun.includes(t.reads[0] ?? -1))
          ? { ...t, status: 'waiting', on: null }
          : t,
      ),
    },
    note:
      `${LOST} is gone, with its memory and its local disk. ` +
      (rerun.length > 0
        ? `The shuffle files of ${list(rerun.map((m) => `map ${m}`))} were there, so the driver must run ${rerun.length === 1 ? 'that map task' : 'those map tasks'} again.${fetching ? ' Reduce tasks that were fetching fail and wait for a retry.' : ''}`
        : stopped.length > 0
          ? `The driver puts ${list(stopped)} back on its list, to run elsewhere.`
          : open
            ? 'No task or shuffle file was on it. The job goes on with half the cores.'
            : 'All tasks are done, so nothing has to run again.'),
  }
}

export function clusterMachine(c: ClusterConfig): Machine<ClusterState, ClusterEvent> {
  return {
    initial: {
      alive: EXECUTORS,
      tasks: c.input.map((_, i) => newTask('map', i, [i])),
      files: [],
      planned: false,
      waves: 0,
    },
    intro: `${plural(c.input.length, 'input partition')}, so ${plural(c.input.length, 'map task')}, and ${CORES} cores. Press Forward and follow the rows into shuffle files and on to the reduce tasks.`,
    step(s, e) {
      switch (e.type) {
        case 'launch':
          return launch(s)
        case 'finish':
          return finish(c, s)
        case 'plan':
          return plan(c, s)
        case 'lose':
          return lose(s)
        case 'join':
          if (s.alive.includes(LOST) || running(s).length > 0) return null
          return {
            state: { ...s, alive: EXECUTORS },
            note: `The cluster manager starts a new ${LOST}. It has free cores and an empty disk: the lost files do not come back with it.`,
          }
        case 'predict':
          if (!asking(c, s) || s.prediction !== undefined) return null
          return {
            state: { ...s, prediction: e.value },
            note: 'Step forward: the driver now plans the reduce stage.',
          }
      }
    },
    next(s) {
      if (running(s).length > 0) return { type: 'finish' }
      if (ready(s).length > 0) return { type: 'launch' }
      if (s.planned || (asking(c, s) && s.prediction === undefined)) return null
      return { type: 'plan' }
    },
  }
}

/** The question belongs on screen: the map stage is complete, or it was answered already. */
export const asking = (c: ClusterConfig, s: ClusterState) =>
  c.ask === true &&
  (s.prediction !== undefined || (!s.planned && s.files.length === c.input.length))
