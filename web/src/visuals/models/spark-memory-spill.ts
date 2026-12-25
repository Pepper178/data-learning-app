// The memory of one executor while its tasks sort: who gets how much, what is evicted and what
// is spilled. The rules are the ones of the unified memory manager:
// https://spark.apache.org/docs/latest/tuning.html#memory-management-overview
// core/src/main/scala/org/apache/spark/memory/UnifiedMemoryManager.scala (execution may use
// all but min(cached, half of the region), and evicts cached blocks above that half),
// ExecutionMemoryPool.scala (each of N running tasks gets at most 1/N) and
// core/src/main/java/org/apache/spark/util/collection/unsafe/sort/UnsafeExternalSorter.java
// (a sort that gets no more memory writes a sorted run, and merges all runs at the end).
//
// Simplified on purpose: every task sorts 2 GB and reads at the same speed, memory is asked for
// in pieces of 256 MB, and a task that may not have the piece spills all it holds.
import type { Machine } from '../kit/sim'

import { formatMb, plural } from './spark-cluster'

export const RESERVED_MB = 300
const FRACTION = 0.6
const STORAGE_FRACTION = 0.5
export const HEAPS_GB = [8, 16] as const
export const CORE_CHOICES = [2, 4, 8] as const
/** What each task has to sort. */
export const NEED_MB = 2_048
const PIECE_MB = 256
const PIECES_PER_STEP = 2
export const BLOCK_MB = 512
export const CACHE_BLOCKS = 6

export interface MemoryConfig {
  heapGb: number
  cores: number
}

export const usable = (c: MemoryConfig) => c.heapGb * 1_024 - RESERVED_MB
export const unified = (c: MemoryConfig) => usable(c) * FRACTION
export const user = (c: MemoryConfig) => usable(c) - unified(c)
/** Cached blocks below this line are never evicted by tasks. */
export const protectedMb = (c: MemoryConfig) => unified(c) * STORAGE_FRACTION

export interface SortTask {
  read: number
  held: number
  /** Sizes of the sorted runs on local disk. */
  runs: readonly number[]
}
export interface MemoryState {
  phase: 'ready' | 'sorting' | 'merging' | 'done'
  tasks: readonly SortTask[]
  /** Blocks of customers in memory and on disk. */
  cached: number
  onDisk: number
  /** Blocks that tasks pushed out. */
  evicted: number
  prediction?: string | null
}
export type MemoryEvent =
  | { type: 'go' }
  | { type: 'cache' }
  | { type: 'unpersist' }
  | { type: 'predict'; value: string | null }

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
export const executionMb = (s: MemoryState) => sum(s.tasks.map((t) => t.held))
export const cachedMb = (s: MemoryState) => s.cached * BLOCK_MB
export const freeMb = (c: MemoryConfig, s: MemoryState) => unified(c) - executionMb(s) - cachedMb(s)
export const spilledMb = (s: MemoryState) => sum(s.tasks.flatMap((t) => t.runs))
/** The most one task may hold now. */
export const shareMb = (c: MemoryConfig, s: MemoryState) =>
  (unified(c) - Math.min(cachedMb(s), protectedMb(c))) / c.cores

/** All tasks read the next rows; each piece needs memory first. */
function read(c: MemoryConfig, s: MemoryState): MemoryState {
  let now = s
  for (let piece = 0; piece < PIECES_PER_STEP; piece++)
    for (let i = 0; i < s.tasks.length; i++) {
      let t = now.tasks[i]
      if (!t || t.read >= NEED_MB) continue
      if (t.held + PIECE_MB > shareMb(c, now)) t = { ...t, runs: [...t.runs, t.held], held: 0 }
      now = put(now, i, t)
      while (freeMb(c, now) < PIECE_MB && cachedMb(now) > protectedMb(c))
        now = {
          ...now,
          cached: now.cached - 1,
          onDisk: now.onDisk + 1,
          evicted: now.evicted + 1,
        }
      now = put(now, i, { ...t, read: t.read + PIECE_MB, held: t.held + PIECE_MB })
    }
  return now
}
const put = (s: MemoryState, i: number, t: SortTask): MemoryState => ({
  ...s,
  tasks: s.tasks.map((x, k) => (k === i ? t : x)),
})

export function memoryMachine(c: MemoryConfig): Machine<MemoryState, MemoryEvent> {
  return {
    initial: {
      phase: 'ready',
      tasks: Array.from({ length: c.cores }, () => ({ read: 0, held: 0, runs: [] })),
      cached: 0,
      onDisk: 0,
      evicted: 0,
    },
    intro: `${c.cores} tasks run on this executor, and each must sort ${formatMb(NEED_MB)}. Cache customers first if you like, then press Forward.`,
    step(s, e) {
      switch (e.type) {
        case 'predict':
          if (s.phase !== 'ready' || s.prediction !== undefined) return null
          return {
            state: { ...s, prediction: e.value },
            note: 'Step forward: the tasks start to read and sort.',
          }
        case 'cache': {
          if (s.cached + s.onDisk > 0) return null
          const fits = Math.min(CACHE_BLOCKS, Math.max(0, Math.floor(freeMb(c, s) / BLOCK_MB)))
          return {
            state: { ...s, cached: fits, onDisk: CACHE_BLOCKS - fits },
            note:
              `${fits} of ${CACHE_BLOCKS} blocks of customers go into free memory. ` +
              (fits < CACHE_BLOCKS
                ? 'Cached data can never push out what tasks hold, so the rest goes to local disk.'
                : `Each task may now hold ${formatMb(shareMb(c, { ...s, cached: fits }))} at most, not ${formatMb(shareMb(c, s))}.`),
          }
        }
        case 'unpersist':
          if (s.cached + s.onDisk === 0) return null
          return {
            state: { ...s, cached: 0, onDisk: 0 },
            note: 'unpersist drops all blocks of customers, in memory and on disk. Tasks can use the space at once.',
          }
        case 'go': {
          if (s.phase === 'done' || (s.phase === 'ready' && s.prediction === undefined)) return null
          if (s.phase === 'merging')
            return {
              state: finish(s),
              note: 'Every task merged its sorted runs into one sorted stream, a little of each run at a time. The job is slower, not broken.',
            }
          const after = read(c, s)
          const ready = after.tasks.every((t) => t.read >= NEED_MB)
          const spilled = spilledMb(after) > spilledMb(s)
          const evicted = after.evicted - s.evicted
          const state: MemoryState = { ...after, phase: ready ? 'merging' : 'sorting' }
          return {
            state: ready && spilledMb(after) === 0 ? finish(state) : state,
            note:
              (evicted > 0
                ? `Tasks need the space: ${plural(evicted, 'cached block')} moved to local disk. Eviction stops at the protected half. `
                : '') +
              (spilled
                ? `A task may hold ${formatMb(shareMb(c, after))} at most. When it needs more, it sorts what it holds, writes it to local disk as a run and starts again.`
                : `Each task has read ${formatMb(after.tasks[0]?.read ?? 0)} and holds it in memory.`) +
              (ready && spilledMb(after) === 0
                ? ' All of it fits, so no run was written, and the memory is free again.'
                : ''),
          }
        }
      }
    },
    next(s) {
      return s.phase === 'done' || (s.phase === 'ready' && s.prediction === undefined)
        ? null
        : { type: 'go' }
    },
  }
}
const finish = (s: MemoryState): MemoryState => ({
  ...s,
  phase: 'done',
  tasks: s.tasks.map((t) => ({ ...t, held: 0 })),
})

const OPTIONS = {
  fits: 'All 2 GB fit in memory',
  spill: 'It spills, and still finishes',
  fail: 'It fails: out of memory',
} as const

/** The learner may cache or unpersist on the way, so the answer comes from what happened. */
export function prediction(s: MemoryState) {
  const spilled = spilledMb(s) > 0
  return {
    question: 'what will happen in a task that sorts 2 GB?',
    options: Object.values(OPTIONS),
    answer: spilled ? OPTIONS.spill : OPTIONS.fits,
    why: spilled
      ? 'Look for Spill (Disk) in the task summary. More partitions, more heap or fewer cores give a task less to hold or more room.'
      : 'The share of one task was over 2 GB. Spill (Disk) stays at 0 in the task summary.',
  }
}

export function code(c: MemoryConfig): string[] {
  return [
    '# spark-defaults.conf',
    `spark.executor.memory  ${c.heapGb}g`,
    `spark.executor.cores  ${c.cores}`,
    'spark.memory.fraction  0.6',
    'spark.memory.storageFraction  0.5',
    '',
    '# job.py',
    'customers.cache()',
    '(orders.sort("order_ts")',
    '  .write.parquet(out))',
  ]
}

// Learn step 1: the container and the heap.

/** spark.executor.memoryOverheadFactor: 0.4 is the default for Python on Kubernetes only. */
export const OVERHEAD = { jvm: 0.1, python: 0.4 } as const
export const overheadMb = (heapGb: number, kind: keyof typeof OVERHEAD) =>
  Math.max(384, heapGb * 1_024 * OVERHEAD[kind])

// Learn step 2: eight rows, room for three.

export const ROWS = [7, 3, 9, 1, 8, 5, 2, 6] as const
export const ROOM = 3
export interface RunState {
  read: number
  memory: readonly number[]
  runs: readonly (readonly number[])[]
  output: readonly number[]
}
const sorted = (xs: readonly number[]) => xs.toSorted((a, b) => a - b)
export const spillMachine: Machine<RunState, 'go'> = {
  initial: { read: 0, memory: [], runs: [], output: [] },
  intro: `A task must sort ${ROWS.length} rows, but its share of memory holds only ${ROOM}.`,
  step(s) {
    if (s.output.length > 0) return null
    if (s.memory.length === ROOM && s.read < ROWS.length)
      return {
        state: { ...s, memory: [], runs: [...s.runs, sorted(s.memory)] },
        note: 'Spill: the rows in memory are sorted and written to local disk as one run. The memory is free again.',
      }
    if (s.read < ROWS.length) {
      const next = ROWS.slice(s.read, s.read + ROOM)
      return {
        state: { ...s, read: s.read + next.length, memory: next },
        note: `The task reads ${next.length} more rows into memory.`,
      }
    }
    return {
      state: { ...s, memory: [], output: sorted([...s.runs.flat(), ...s.memory]) },
      note: 'Merge: every run is sorted already, so the task only compares the first row of each and takes the smallest.',
    }
  },
  next: () => 'go',
}
export const spillLabel = (s: RunState) =>
  s.memory.length === ROOM && s.read < ROWS.length
    ? 'Spill to disk'
    : s.read < ROWS.length
      ? 'Read rows'
      : 'Merge'

// Learn step 3: four errors and where they come from.

export type Trouble = 'driver' | 'heap' | 'overhead' | 'gc'
export const TROUBLES: Record<
  Trouble,
  { label: string; at: 'driver' | 'heap' | 'overhead'; word: string; cause: string; fix: string }
> = {
  driver: {
    label: 'OutOfMemoryError in the driver log',
    at: 'driver',
    word: 'heap full',
    cause: 'collect(), toPandas() or a big broadcast brought rows here',
    fix: 'Keep big results on the executors: write them, or aggregate first.',
  },
  heap: {
    label: 'Java heap space in one task',
    at: 'heap',
    word: 'heap full',
    cause: 'one huge record, or all rows of a hot key',
    fix: 'Fix the skew or use more partitions, so one task holds less.',
  },
  overhead: {
    label: 'Container killed, over the limit',
    at: 'overhead',
    word: 'over the limit',
    cause: 'Python workers, Arrow or native code grew',
    fix: 'Raise spark.executor.memoryOverhead. A bigger heap does not help here.',
  },
  gc: {
    label: 'GC takes 40% of the task time',
    at: 'heap',
    word: 'nearly full',
    cause: 'many live objects, so the JVM keeps cleaning',
    fix: 'Cache less, or use more partitions.',
  },
}

// Learn step 4: minutes with and without a cache.

export const COMPUTE_MIN = 10
const STORE_MIN = 3
const REUSE_MIN = 1
export const cacheMinutes = (actions: number) => ({
  without: actions * COMPUTE_MIN,
  with: COMPUTE_MIN + STORE_MIN + (actions - 1) * REUSE_MIN,
})

// Learn step 5: one node, cut into executors.

export const NODE_GB = 128
export const NODE_CORES = 32
export const OS_GB = 8
export type Layout = 'one' | 'six' | 'thirtyTwo'
export const LAYOUTS: Record<
  Layout,
  { executors: number; cores: number; heapGb: number; note: string }
> = {
  one: {
    executors: 1,
    cores: 32,
    heapGb: 109,
    note: 'One big heap means long GC pauses, and one crash stops all 32 tasks.',
  },
  six: {
    executors: 6,
    cores: 5,
    heapGb: 18,
    note: 'A good start: more than 3 GB of heap per core, short GC pauses, and two cores left for the OS.',
  },
  thirtyTwo: {
    executors: 32,
    cores: 1,
    heapGb: 3.3,
    note: 'Every executor pays its own overhead, and every broadcast table is on this machine 32 times.',
  },
}
export const containerGb = (l: Layout) =>
  LAYOUTS[l].heapGb + overheadMb(LAYOUTS[l].heapGb, 'jvm') / 1_024
