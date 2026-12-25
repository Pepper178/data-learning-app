// One run through retries, an If/else task, a For each task and a last task with a Run if
// condition, one cause at a time.
// Retries are a task setting, off unless set (serverless can optimise them by default), and a
// timed out or failed attempt starts again from the beginning:
// https://docs.databricks.com/aws/en/jobs/configure-task
// Run if conditions, Upstream failed and Excluded: https://docs.databricks.com/aws/en/jobs/run-if
// If/else operators: https://docs.databricks.com/aws/en/jobs/if-else
// For each, concurrency 1 by default: https://docs.databricks.com/aws/en/jobs/for-each
// Row counts and region names are example values; one step is one round of iterations.
import { predictOnce } from './predict-once'

export type RunIf =
  | 'ALL_SUCCESS'
  | 'AT_LEAST_ONE_SUCCESS'
  | 'NONE_FAILED'
  | 'ALL_DONE'
  | 'AT_LEAST_ONE_FAILED'
  | 'ALL_FAILED'

export const RUN_IF: Record<RunIf, string> = {
  ALL_SUCCESS: 'All succeeded',
  AT_LEAST_ONE_SUCCESS: 'At least one succeeded',
  NONE_FAILED: 'None failed',
  ALL_DONE: 'All done',
  AT_LEAST_ONE_FAILED: 'At least one failed',
  ALL_FAILED: 'All failed',
}

export type Upstream = 'succeeded' | 'failed' | 'upstream failed' | 'excluded'
export type Verdict = 'runs' | 'Upstream failed' | 'Excluded'

/** What a task with this condition does, given how its upstream tasks ended. */
export function runIf(condition: RunIf, ups: readonly Upstream[]): Verdict {
  if (ups.every((u) => u === 'excluded')) return 'Excluded'
  const failed = ups.filter((u) => u === 'failed' || u === 'upstream failed').length
  // An excluded upstream task counts as successful.
  const ok = ups.length - failed
  switch (condition) {
    case 'ALL_SUCCESS':
      return failed === 0 ? 'runs' : 'Upstream failed'
    case 'AT_LEAST_ONE_SUCCESS':
      return ok > 0 ? 'runs' : 'Upstream failed'
    case 'NONE_FAILED':
      return failed === 0 ? 'runs' : 'Upstream failed'
    case 'ALL_DONE':
      return 'runs'
    case 'AT_LEAST_ONE_FAILED':
      return failed > 0 ? 'runs' : 'Excluded'
    case 'ALL_FAILED':
      return failed === ups.length ? 'runs' : 'Excluded'
  }
}

export const REGIONS = ['eu', 'us', 'apac', 'latam'] as const

export interface Settings {
  retries: 0 | 2
  fails: 'never' | 'once' | 'always'
  rows: 120 | 0
  concurrency: 1 | 2 | 4
  condition: RunIf
}

export interface FlowState extends Settings {
  phase: 'load' | 'if' | 'loop' | 'wrap' | 'done'
  attempts: readonly ('running' | 'failed' | 'succeeded')[]
  branch: 'true' | 'false' | null
  /** Iterations finished, and running now. */
  finished: number
  running: number
  rounds: number
  wrap: Verdict | null
}

export type FlowEvent = { type: 'next' } | { type: 'fail' } | ({ type: 'set' } & Settings)

export const fresh = (s: Settings): FlowState => ({
  retries: s.retries,
  fails: s.fails,
  rows: s.rows,
  concurrency: s.concurrency,
  condition: s.condition,
  phase: 'load',
  attempts: [],
  branch: null,
  finished: 0,
  running: 0,
  rounds: 0,
  wrap: null,
})

export function loadResult(s: FlowState): 'succeeded' | 'failed' | null {
  if (s.phase === 'load') return null
  return s.attempts.at(-1) === 'succeeded' ? 'succeeded' : 'failed'
}

/** How the two upstream tasks of wrap_up ended: load and per_region. */
export function upstream(s: FlowState): Upstream[] {
  const load = loadResult(s) ?? 'succeeded'
  return [
    load,
    load === 'failed' ? 'upstream failed' : s.branch === 'false' ? 'excluded' : 'succeeded',
  ]
}

function endAttempt(s: FlowState, fails: boolean) {
  const n = s.attempts.length
  const attempts = [...s.attempts.slice(0, -1), fails ? 'failed' : 'succeeded'] as const
  if (!fails)
    return {
      state: { ...s, attempts, phase: 'if' as const },
      note: `Attempt ${n} of load succeeds.`,
    }
  const again = n <= s.retries
  return {
    state: { ...s, attempts, phase: again ? ('load' as const) : ('if' as const) },
    note: again
      ? `Attempt ${n} of load fails. The retry policy allows ${s.retries}, so it runs again from the start.`
      : s.retries === 0
        ? 'load fails. It has no retry policy, so the task is failed.'
        : `Attempt ${n} of load fails and no retry is left: the task is failed.`,
  }
}

function next(s: FlowState) {
  switch (s.phase) {
    case 'load': {
      if (s.attempts.at(-1) !== 'running')
        return {
          state: { ...s, attempts: [...s.attempts, 'running' as const] },
          note: `Attempt ${s.attempts.length + 1} of load starts.`,
        }
      return endAttempt(s, s.fails === 'always' || (s.fails === 'once' && s.attempts.length === 1))
    }
    case 'if': {
      if (loadResult(s) === 'failed')
        return {
          state: { ...s, phase: 'wrap' as const },
          note: 'load failed, so has_rows cannot run, and neither can per_region: both are Upstream failed.',
        }
      const branch = s.rows > 0 ? ('true' as const) : ('false' as const)
      return {
        state: { ...s, branch, phase: branch === 'true' ? ('loop' as const) : ('wrap' as const) },
        note:
          branch === 'true'
            ? `has_rows: ${s.rows} > 0 is true. per_region, on the true branch, runs.`
            : 'has_rows: 0 > 0 is false. per_region is on the true branch, so it is Excluded. That is not a failure.',
      }
    }
    case 'loop': {
      if (s.running === 0) {
        const running = Math.min(s.concurrency, REGIONS.length - s.finished)
        const names = REGIONS.slice(s.finished, s.finished + running).join(', ')
        return {
          state: { ...s, running, rounds: s.rounds + 1 },
          note: `per_region starts ${running === 1 ? 'one iteration' : `${running} iterations`}: ${names}.`,
        }
      }
      const finished = s.finished + s.running
      const done = finished === REGIONS.length
      return {
        state: { ...s, finished, running: 0, phase: done ? ('wrap' as const) : ('loop' as const) },
        note: done
          ? `All ${REGIONS.length} iterations are done, so per_region succeeds.`
          : `${finished} of ${REGIONS.length} iterations are done.`,
      }
    }
    case 'wrap': {
      const wrap = runIf(s.condition, upstream(s))
      return {
        state: { ...s, wrap, phase: 'done' as const },
        note: `wrap_up has Run if ${RUN_IF[s.condition]}: ${
          wrap === 'runs' ? 'it runs' : `it is ${wrap}`
        }. The run is over.`,
      }
    }
    case 'done':
      return null
  }
}

function step(s: FlowState, event: FlowEvent) {
  switch (event.type) {
    case 'set': {
      const after = fresh(event)
      if (JSON.stringify(after) === JSON.stringify(fresh(s))) return null
      return { state: after, note: 'New settings, new run. Step forward.' }
    }
    case 'next':
      return next(s)
    case 'fail':
      if (s.phase !== 'load' || s.attempts.at(-1) !== 'running') return null
      return endAttempt(s, true)
  }
}

export const MACHINE = predictOnce<FlowState, FlowEvent>(
  {
    initial: fresh({
      retries: 2,
      fails: 'once',
      rows: 120,
      concurrency: 2,
      condition: 'ALL_SUCCESS',
    }),
    intro: 'Four tasks: load, then has_rows, then per_region, and wrap_up at the end.',
    step,
    next: (s) => (s.phase === 'done' ? null : { type: 'next' }),
  },
  {
    place: 'run',
    ask: (s) => {
      if (s.phase !== 'wrap') return null
      const answer = runIf(s.condition, upstream(s))
      const [load, loop] = upstream(s)
      return {
        text: `load: ${load}; per_region: ${loop}. What does wrap_up do?`,
        options: ['runs', 'Upstream failed', 'Excluded'],
        answer,
        why: `Run if ${RUN_IF[s.condition]} looks at both. An excluded task counts as a success, an upstream failed one as a failure.`,
      }
    },
    decides: (event, s) => event.type === 'next' && s.phase === 'wrap',
  },
)

export function code(s: Settings): string[] {
  return [
    '- task_key: load',
    `  max_retries: ${s.retries}`,
    '- task_key: has_rows',
    '  condition_task:',
    '    op: GREATER_THAN',
    '    left: >-',
    '      {{tasks.load.values.n}}',
    '    right: "0"',
    '- task_key: per_region',
    '  for_each_task:',
    `    concurrency: ${s.concurrency}`,
    '- task_key: wrap_up',
    `  run_if: ${s.condition}`,
  ]
}

/** The line the last step is about. */
export function focusLine(s: FlowState): number | undefined {
  if (s.phase === 'done') return 12
  if (s.phase === 'load') return s.attempts.length > 0 ? 1 : undefined
  if (s.phase === 'loop') return s.rounds > 0 ? 10 : 4
  if (s.phase === 'if') return 1
  return s.branch === null ? undefined : s.branch === 'false' ? 4 : 10
}
