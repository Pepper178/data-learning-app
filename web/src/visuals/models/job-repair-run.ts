// A five-task run with one broken task: trace the tasks that did not start back to it, fix it
// and repair the run.
// A task with the default Run if does not start when an upstream task failed; it is marked
// Upstream failed: https://docs.databricks.com/aws/en/jobs/run-if
// A repair re-runs only the unsuccessful tasks and the tasks that depend on them, with the
// current settings, and keeps the rest:
// https://docs.databricks.com/aws/en/jobs/repair-job-failures
// Run now starts a new run of every task. Task names and errors are example values.
import { predictOnce } from './predict-once'

export type TaskId = 'load_orders' | 'load_fx' | 'convert' | 'fx_audit' | 'report'
export type Broken = 'load_fx' | 'convert' | 'report'
export type Status = 'not run' | 'succeeded' | 'failed' | 'upstream failed'

/** In an order in which every task comes after the ones it depends on. */
export const TASKS: readonly TaskId[] = ['load_orders', 'load_fx', 'convert', 'fx_audit', 'report']
export const DEPS: Record<TaskId, readonly TaskId[]> = {
  load_orders: [],
  load_fx: [],
  convert: ['load_orders', 'load_fx'],
  fx_audit: ['load_fx'],
  report: ['convert'],
}

export const ERRORS: Record<Broken, string> = {
  load_fx: '401: the API token expired',
  convert: 'column "rate" not found',
  report: 'no SELECT on kpi_day',
}

export interface RepairState {
  broken: Broken
  /** Whether the cause has been fixed. */
  fixed: boolean
  status: Record<TaskId, Status>
  /** How often each task has started. */
  starts: Record<TaskId, number>
  opened: TaskId | null
  repairs: number
  /** Runs of the job, a repair not counted. */
  runs: number
}

export type RepairEvent =
  | { type: 'run' }
  | { type: 'open'; task: TaskId }
  | { type: 'fix' }
  | { type: 'repair' }
  | { type: 'now' }
  | { type: 'set'; broken: Broken }

const all = <T>(value: T) => Object.fromEntries(TASKS.map((t) => [t, value])) as Record<TaskId, T>

const fresh = (broken: Broken): RepairState => ({
  broken,
  fixed: false,
  status: all<Status>('not run'),
  starts: all(0),
  opened: null,
  repairs: 0,
  runs: 0,
})

export const unsuccessful = (s: RepairState) =>
  TASKS.filter((t) => s.status[t] === 'failed' || s.status[t] === 'upstream failed')

/** The tasks a repair runs: unsuccessful ones and everything that depends on them. */
export function repairSet(s: RepairState): TaskId[] {
  const out = new Set<TaskId>(unsuccessful(s))
  for (const t of TASKS) if (DEPS[t].some((d) => out.has(d))) out.add(t)
  return TASKS.filter((t) => out.has(t))
}

function execute(s: RepairState, tasks: readonly TaskId[]): RepairState {
  const status = { ...s.status }
  const starts = { ...s.starts }
  for (const t of TASKS) {
    if (!tasks.includes(t)) continue
    if (DEPS[t].some((d) => status[d] !== 'succeeded')) status[t] = 'upstream failed'
    else {
      starts[t] += 1
      status[t] = t === s.broken && !s.fixed ? 'failed' : 'succeeded'
    }
  }
  return { ...s, status, starts, opened: null }
}

/** The next task to open when following the arrows back from the end of the graph. */
export function traceNext(s: RepairState): TaskId | null {
  if (unsuccessful(s).length === 0 || s.opened === s.broken) return null
  if (s.opened === null)
    return [...TASKS].reverse().find((t) => unsuccessful(s).includes(t)) ?? null
  return DEPS[s.opened].find((d) => unsuccessful(s).includes(d)) ?? s.broken
}

export function detail(s: RepairState, t: TaskId): string {
  const status = s.status[t]
  if (status === 'failed') return `It ran and failed: ${ERRORS[s.broken]}.`
  if (status === 'upstream failed') {
    const blockers = DEPS[t].filter((d) => unsuccessful(s).includes(d))
    return `It never started, so it has no error of its own. It waits on ${blockers.join(' and ')}.`
  }
  if (status === 'succeeded') return 'It succeeded. Nothing to fix here.'
  return 'It has not run yet.'
}

const list = (ids: readonly string[]) =>
  ids.length < 2 ? (ids[0] ?? '') : `${ids.slice(0, -1).join(', ')} and ${ids.at(-1) ?? ''}`

function step(s: RepairState, event: RepairEvent) {
  switch (event.type) {
    case 'set':
      return event.broken === s.broken
        ? null
        : { state: fresh(event.broken), note: 'A different problem. Step forward to run.' }
    case 'run': {
      if (s.runs > 0) return null
      const after = execute({ ...s, runs: 1 }, TASKS)
      const skipped = TASKS.filter((t) => after.status[t] === 'upstream failed')
      return {
        state: after,
        note: `The run ends with ${s.broken} red${
          skipped.length > 0 ? ` and ${list(skipped)} never started` : ''
        }.`,
      }
    }
    case 'open':
      if (s.runs === 0 || event.task === s.opened) return null
      return {
        state: { ...s, opened: event.task },
        note: `${event.task}: ${detail(s, event.task)}`,
      }
    case 'fix':
      if (s.fixed || unsuccessful(s).length === 0) return null
      return {
        state: { ...s, fixed: true },
        note: `The cause in ${s.broken} is fixed. The run still shows the old results.`,
      }
    case 'repair': {
      const tasks = repairSet(s)
      if (tasks.length === 0) return null
      const after = execute({ ...s, repairs: s.repairs + 1 }, tasks)
      const kept = TASKS.filter((t) => !tasks.includes(t))
      return {
        state: after,
        note: s.fixed
          ? `The repair ran ${list(tasks)} and kept ${list(kept)}. The run succeeds.`
          : `The repair ran ${list(tasks)}, but nothing was fixed, so ${s.broken} fails again.`,
      }
    }
    case 'now': {
      if (s.runs === 0) return null
      const after = execute({ ...s, runs: s.runs + 1, status: all<Status>('not run') }, TASKS)
      return {
        state: after,
        note: `Run now is a new run of the whole job: every task that can start runs again${
          s.fixed ? '.' : `, and ${s.broken} fails again.`
        }`,
      }
    }
  }
}

export const MACHINE = predictOnce<RepairState, RepairEvent>(
  {
    initial: fresh('load_fx'),
    intro: 'Five tasks, and one of them has a problem. Step forward to run the job.',
    step,
    next: (s) => {
      if (s.runs === 0) return { type: 'run' }
      if (unsuccessful(s).length === 0) return null
      if (!s.fixed) {
        const task = traceNext(s)
        return task ? { type: 'open', task } : { type: 'fix' }
      }
      return { type: 'repair' }
    },
  },
  {
    place: 'run',
    ask: (s) =>
      s.fixed && unsuccessful(s).length > 0
        ? {
            text: 'How many of the 5 tasks does a repair run?',
            options: ['1', '2', '4', '5'],
            answer: String(repairSet(s).length),
            why: 'A repair runs the unsuccessful tasks and what depends on them. The rest keep their results.',
          }
        : null,
    decides: (event) => event.type === 'repair' || event.type === 'now',
  },
)
