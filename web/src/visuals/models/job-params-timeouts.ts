// One run of a job with two tasks: how run_date reaches the task `load`, and what a duration
// warning and a timeout do while it runs.
// Job parameters are pushed down to tasks, and on the same key the job parameter takes precedence:
// https://docs.databricks.com/aws/en/jobs/parameter-use
// {{job.start_time.iso_date}} is filled in when the run starts, in UTC:
// https://docs.databricks.com/aws/en/jobs/dynamic-value-references
// A run past its timeout is Timed Out; a warning threshold only raises an event:
// https://docs.databricks.com/aws/en/jobs/configure-job
// on_failure also covers TIMED_OUT, and a timeout is not retried unless retry_on_timeout is set
// (JobEmailNotifications and Task in the Jobs API, as described in
// https://github.com/databricks/databricks-sdk-py/blob/main/databricks/sdk/service/jobs.py).
// Dates, durations and limits are example values. The warning and timeout are set on the task.
import { predictOnce } from './predict-once'

export const TODAY = '2026-12-25'
export const OVERRIDE = '2026-11-03'
export const OWN = '2026-01-01'
export const WARNING = 90
export const TIMEOUT = 240
/** The next morning, when somebody finally looks. */
export const MORNING = 19 * 60

export type Limits = 'none' | 'warn' | 'both'
export type Work = 40 | 100 | 300 | 'hangs'

export interface Settings {
  override: boolean
  own: boolean
  limits: Limits
  work: Work
}

export interface RunState extends Settings {
  stage: 'ready' | 'resolved' | 'running' | 'done' | 'stuck'
  minute: number
  load: 'waiting' | 'running' | 'succeeded' | 'timed out'
  warned: boolean
  mail: readonly string[]
}

export type RunEvent =
  | { type: 'resolve' }
  | { type: 'push' }
  | { type: 'wait' }
  | { type: 'hang' }
  | ({ type: 'set' } & Settings)

const fresh = (settings: Settings): RunState => ({
  ...settings,
  stage: 'ready',
  minute: 0,
  load: 'waiting',
  warned: false,
  mail: [],
})

/** The value of the job parameter for this run. */
export const jobValue = (s: Settings) => (s.override ? OVERRIDE : TODAY)

export const duration = (m: number) =>
  m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`

function wait(s: RunState) {
  const ends = s.work === 'hangs' ? Infinity : s.work
  const warning = s.limits !== 'none' && !s.warned ? WARNING : Infinity
  const timeout = s.limits === 'both' ? TIMEOUT : Infinity
  const at = Math.min(ends, warning, timeout)
  if (at === Infinity)
    return {
      state: { ...s, stage: 'stuck' as const, minute: MORNING },
      note:
        s.limits === 'none'
          ? '19 hours later load is still running. There is no timeout and no notification, so nobody was told.'
          : '19 hours later load is still running. The one warning went out long ago; only a timeout would end the task.',
    }
  if (at === ends)
    return {
      state: { ...s, stage: 'done' as const, minute: at, load: 'succeeded' as const },
      note: `load succeeds after ${duration(at)}, and report starts.${s.warned ? ' The warning did not stop it.' : ''}`,
    }
  if (at === warning)
    return {
      state: {
        ...s,
        minute: at,
        warned: true,
        mail: [...s.mail, `load is running longer than ${duration(WARNING)}`],
      },
      note: `At ${duration(WARNING)} the duration warning sends an email. load keeps running.`,
    }
  return {
    state: {
      ...s,
      stage: 'done' as const,
      minute: at,
      load: 'timed out' as const,
      mail: [...s.mail, 'load failed: Timed Out'],
    },
    note: `At ${duration(TIMEOUT)} the timeout stops load: Timed Out. That counts as a failure, so on_failure sends an email, and report does not run.`,
  }
}

function step(s: RunState, event: RunEvent) {
  switch (event.type) {
    case 'set': {
      const { override, own, limits, work } = event
      if (override === s.override && own === s.own && limits === s.limits && work === s.work)
        return null
      return {
        state: fresh({ override, own, limits, work }),
        note: 'New settings, new run. Step forward to start it.',
      }
    }
    case 'resolve':
      if (s.stage !== 'ready') return null
      return {
        state: { ...s, stage: 'resolved' as const },
        note: s.override
          ? `The run starts. Run now passed run_date=${OVERRIDE}, which replaces the default for this run only.`
          : `The run starts, and {{job.start_time.iso_date}} in the default is filled in: ${TODAY} (UTC).`,
      }
    case 'push':
      if (s.stage !== 'resolved') return null
      return {
        state: { ...s, stage: 'running' as const, load: 'running' as const },
        note: s.own
          ? `run_date is pushed down to load. load also has its own run_date=${OWN}, but on the same key the job parameter wins.`
          : `run_date is pushed down to load, which reads ${jobValue(s)} from its widget and starts.`,
      }
    case 'wait':
      return s.stage === 'running' ? wait(s) : null
    case 'hang':
      if (s.work === 'hangs' || s.stage === 'done' || s.stage === 'stuck') return null
      return {
        state: { ...s, work: 'hangs' as const },
        note: 'The query in load hangs: it will never finish on its own.',
      }
  }
}

export const MACHINE = predictOnce<RunState, RunEvent>(
  {
    initial: fresh({ override: false, own: true, limits: 'both', work: 100 }),
    intro:
      'The job has the parameter run_date. The task load has a parameter with the same name. Step forward to start a run.',
    step,
    next: (s) =>
      s.stage === 'ready'
        ? { type: 'resolve' }
        : s.stage === 'resolved'
          ? { type: 'push' }
          : s.stage === 'running'
            ? { type: 'wait' }
            : null,
  },
  {
    place: 'run',
    ask: (s) =>
      (s.stage === 'ready' || s.stage === 'resolved') && (s.own || s.override)
        ? {
            text: 'Which run_date will load read?',
            options: [TODAY, OVERRIDE, OWN],
            answer: jobValue(s),
            why: s.own
              ? "The job parameter takes precedence over the task's parameter with the same key."
              : 'Run now with different parameters replaces the default for this run.',
          }
        : null,
    decides: (event) => event.type === 'push',
  },
)

export function code(s: Settings): string[] {
  return [
    'parameters:',
    '  - name: run_date',
    '    default: >-',
    '      {{job.start_time.iso_date}}',
    '# task load',
    'base_parameters:',
    s.own ? `  run_date: "${OWN}"` : '  {}',
    ...(s.limits === 'both' ? [`timeout_seconds: ${TIMEOUT * 60}`] : []),
    ...(s.limits === 'none'
      ? []
      : [
          'health:',
          '  rules:',
          '  - metric: RUN_DURATION_SECONDS',
          '    op: GREATER_THAN',
          `    value: ${WARNING * 60}`,
          '# emails: on failure and on the',
          '# duration warning',
        ]),
  ]
}

/** Index of the line the last step is about. */
export function focusLine(s: RunState): number | undefined {
  const lines = code(s)
  const at = (start: string) => {
    const i = lines.findIndex((l) => l.startsWith(start))
    return i < 0 ? undefined : i
  }
  if (s.load === 'timed out') return at('timeout_seconds')
  if (s.stage === 'resolved') return 3
  if (s.stage === 'running') return s.warned ? at('    value') : s.own ? 6 : 1
  return undefined
}
