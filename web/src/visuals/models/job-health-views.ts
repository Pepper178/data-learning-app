// Worked examples for the job health lesson.
// Run results, including Succeeded with failures (some tasks failed, all leaf tasks
// succeeded): https://docs.databricks.com/aws/en/jobs/monitor
export type Fails = 'nothing' | 'fetch_fx' | 'publish'

/** fetch_fx → publish; publish has Run if All done and is the only leaf task. */
export function result(fails: Fails) {
  if (fails === 'publish') return 'Failed'
  return fails === 'fetch_fx' ? 'Succeeded with failures' : 'Succeeded'
}

export type Wait = 'compute' | 'retry' | 'upstream'

/** One task of a run, in minutes. Example times. */
export const WAITS: Record<
  Wait,
  {
    label: string
    spans: { from: number; to: number; kind: 'waiting' | 'failed' | 'work' }[]
    note: string
  }
> = {
  upstream: {
    label: 'a long task before it',
    spans: [{ from: 6, to: 8, kind: 'work' }],
    note: 'It was blocked for 6 minutes. Look at the task before it.',
  },
  compute: {
    label: 'compute starting',
    spans: [
      { from: 0, to: 6, kind: 'waiting' },
      { from: 6, to: 8, kind: 'work' },
    ],
    note: '6 minutes go by before any line of the task runs. Its own logs show no work then.',
  },
  retry: {
    label: 'a retry',
    spans: [
      { from: 0, to: 2, kind: 'failed' },
      { from: 2, to: 6, kind: 'waiting' },
      { from: 6, to: 8, kind: 'work' },
    ],
    note: 'A first attempt failed, then the retry interval passed. The error is in the first attempt.',
  },
}

export type Pattern = 'task' | 'night' | 'overlap'
export type Cell = 'ok' | 'fail' | 'up' | 'skip'

export const PATTERNS: Record<Pattern, { label: string; rows: Cell[][]; note: string }> = {
  task: {
    label: 'one row',
    rows: [
      ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'],
      ['ok', 'fail', 'ok', 'fail', 'ok', 'fail'],
      ['ok', 'up', 'ok', 'up', 'ok', 'up'],
    ],
    note: 'load fails again and again: fix that task. publish only follows it.',
  },
  night: {
    label: 'one column',
    rows: [
      ['ok', 'ok', 'fail', 'ok', 'ok', 'ok'],
      ['ok', 'ok', 'up', 'ok', 'ok', 'ok'],
      ['ok', 'ok', 'up', 'ok', 'ok', 'ok'],
    ],
    note: 'One bad run among good ones: check what was different that night.',
  },
  overlap: {
    label: 'every other run',
    rows: [
      ['ok', 'skip', 'ok', 'skip', 'ok', 'skip'],
      ['ok', 'skip', 'ok', 'skip', 'ok', 'skip'],
      ['ok', 'skip', 'ok', 'skip', 'ok', 'skip'],
    ],
    note: 'Whole runs are missing: each good run lasts past the next start.',
  },
}
