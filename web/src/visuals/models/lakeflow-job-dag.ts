// A five-task Lakeflow job in time. A task starts when the tasks it depends on have finished,
// and tasks with no path between them can run at the same time; with the default Run if (All
// succeeded) a task whose upstream failed is marked Upstream failed:
// https://docs.databricks.com/aws/en/jobs/run-if
// A job cluster can be shared by tasks of one run, and SQL tasks run on a SQL warehouse:
// https://docs.databricks.com/aws/en/jobs/compute
// All durations and start-up times are example values.
import { predictOnce } from './predict-once'

export type Shape = 'side' | 'chain'
export type Compute = 'serverless' | 'shared' | 'each'
export type TaskId = 'ingest' | 'clean' | 'checks' | 'daily_kpis' | 'refresh_dash'
export type Status = 'blocked' | 'starting' | 'running' | 'succeeded' | 'failed' | 'upstream failed'

interface Task {
  id: TaskId
  kind: string
  minutes: number
  /** Needs cluster or serverless compute that has to start. */
  cluster: boolean
}

/** In an order in which every task comes after the ones it can depend on. */
export const TASKS: readonly Task[] = [
  { id: 'ingest', kind: 'Pipeline', minutes: 6, cluster: false },
  { id: 'clean', kind: 'Notebook', minutes: 8, cluster: true },
  { id: 'checks', kind: 'Python script', minutes: 5, cluster: true },
  { id: 'daily_kpis', kind: 'SQL', minutes: 4, cluster: false },
  { id: 'refresh_dash', kind: 'Dashboard', minutes: 2, cluster: false },
]

export function depsOf(shape: Shape): Record<TaskId, TaskId[]> {
  return {
    ingest: [],
    clean: ['ingest'],
    checks: ['clean'],
    daily_kpis: shape === 'side' ? ['clean'] : ['checks'],
    refresh_dash: shape === 'side' ? ['daily_kpis', 'checks'] : ['daily_kpis'],
  }
}

export const SETUP: Record<Compute, number> = { serverless: 1, shared: 5, each: 5 }

export interface DagState {
  shape: Shape
  compute: Compute
  /** Minutes since the run started. */
  t: number
  failed: { id: TaskId; at: number } | null
}

export interface Planned {
  id: TaskId
  /** When the task may start: its upstream tasks have finished. */
  start: number
  /** Minutes of compute start-up before the work. */
  setup: number
  end: number
  /** An upstream task failed, so it never runs. */
  skipped: boolean
}

/** When each task runs, computed from the graph and the compute. */
export function plan(s: DagState): Record<TaskId, Planned> {
  const deps = depsOf(s.shape)
  const out = {} as Record<TaskId, Planned>
  let clusterStarted = false
  for (const task of TASKS) {
    const ups = deps[task.id].map((d) => out[d])
    const start = Math.max(0, ...ups.map((u) => u.end))
    if (ups.some((u) => u.skipped || u.id === s.failed?.id)) {
      out[task.id] = { id: task.id, start, setup: 0, end: start, skipped: true }
      continue
    }
    const setup = !task.cluster
      ? 0
      : s.compute === 'shared' && clusterStarted
        ? 0
        : SETUP[s.compute]
    if (task.cluster) clusterStarted = true
    const end = s.failed?.id === task.id ? s.failed.at : start + setup + task.minutes
    out[task.id] = { id: task.id, start, setup, end, skipped: false }
  }
  return out
}

export function status(s: DagState, id: TaskId): Status {
  const p = plan(s)[id]
  if (p.skipped) return s.t >= p.start ? 'upstream failed' : 'blocked'
  if (s.failed?.id === id) return 'failed'
  if (s.t >= p.end) return 'succeeded'
  const waits = depsOf(s.shape)[id].length > 0
  // At minute 0 only a task without upstream tasks has started.
  if (waits && (p.start === 0 || s.t < p.start)) return 'blocked'
  return s.t < p.start + p.setup ? 'starting' : 'running'
}

export const active = (s: DagState) =>
  TASKS.filter((t) => ['starting', 'running'].includes(status(s, t.id))).map((t) => t.id)

/** The next minute at which something changes, or null when the run is over. */
export function nextMoment(s: DagState): number | null {
  const times = Object.values(plan(s)).flatMap((p) =>
    p.skipped ? [p.start] : [p.start + p.setup, p.end],
  )
  const later = times.filter((t) => t > s.t)
  return later.length === 0 ? null : Math.min(...later)
}

export const total = (s: DagState) => Math.max(...Object.values(plan(s)).map((p) => p.end))

export type DagEvent =
  { type: 'advance' } | { type: 'fail' } | { type: 'set'; shape: Shape; compute: Compute }

const list = (ids: readonly string[]) =>
  ids.length < 2 ? (ids[0] ?? '') : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1) ?? ''}`

function describe(before: DagState, after: DagState): string {
  const said: string[] = []
  const changed = (to: Status) =>
    TASKS.map((t) => t.id).filter((id) => status(after, id) === to && status(before, id) !== to)
  const succeeded = changed('succeeded')
  if (succeeded.length > 0) said.push(`${list(succeeded)} succeeded.`)
  const started = [...changed('starting'), ...changed('running')].filter(
    (id) => !['starting', 'running'].includes(status(before, id)),
  )
  if (started.length > 0)
    said.push(`${list(started)} ${started.length > 1 ? 'start, side by side' : 'starts'}.`)
  const working = changed('running').filter((id) => status(before, id) === 'starting')
  if (working.length > 0) said.push(`Compute is up: ${list(working)} now runs its code.`)
  const skipped = changed('upstream failed')
  if (skipped.length > 0) said.push(`${list(skipped)} will not run: Upstream failed.`)
  if (nextMoment(after) === null) said.push(`The run is over after ${total(after)} minutes.`)
  return said.join(' ')
}

function step(s: DagState, event: DagEvent) {
  switch (event.type) {
    case 'set':
      if (event.shape === s.shape && event.compute === s.compute) return null
      return {
        state: { shape: event.shape, compute: event.compute, t: 0, failed: null },
        note: 'The job changed. This is a new run: step forward.',
      }
    case 'advance': {
      const at = nextMoment(s)
      if (at === null) return null
      const after = { ...s, t: at }
      return { state: after, note: `Minute ${at}. ${describe(s, after)}` }
    }
    case 'fail': {
      const id = active(s)[0]
      if (s.failed || id === undefined) return null
      const after = { ...s, failed: { id, at: s.t } }
      return {
        state: after,
        note: `${id} fails at minute ${s.t}. Tasks that need it cannot run; tasks that do not are not affected. ${describe(s, after)}`,
      }
    }
  }
}

const startOptions = ['checks only', 'daily_kpis and checks', 'all three that are left']

export const MACHINE = predictOnce<DagState, DagEvent>(
  {
    initial: { shape: 'side', compute: 'shared', t: 0, failed: null },
    intro: 'The run starts. ingest has no upstream task, so it starts at once. Step forward.',
    step,
    next: (s) => (nextMoment(s) === null ? null : { type: 'advance' }),
  },
  {
    place: 'run',
    ask: (s) =>
      !s.failed && status(s, 'clean') === 'running'
        ? {
            text: 'When clean succeeds, what starts?',
            options: startOptions,
            answer: startOptions[s.shape === 'side' ? 1 : 0] ?? '',
            why:
              s.shape === 'side'
                ? 'Both depend only on clean, and no path joins them.'
                : 'daily_kpis now waits for checks, and refresh_dash waits for daily_kpis.',
          }
        : null,
    decides: (event, s) =>
      event.type === 'fail' || (event.type === 'advance' && nextMoment(s) === plan(s).clean.end),
  },
)

export function code(shape: Shape): string[] {
  const deps = depsOf(shape)
  return (['checks', 'daily_kpis', 'refresh_dash'] as const).flatMap((id) => [
    `- task_key: ${id}`,
    '  depends_on:',
    ...deps[id].map((d) => `  - task_key: ${d}`),
  ])
}
