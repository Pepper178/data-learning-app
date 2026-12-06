// One run of the nightly orders DAG: extract >> load >> report. Each step is the state of
// the three task instances. With "fail", load fails once, retries (retries=1) and fails
// again, so report becomes upstream_failed.
export const TASKS = ['extract', 'load', 'report'] as const
export type State =
  | 'none'
  | 'scheduled'
  | 'queued'
  | 'running'
  | 'success'
  | 'up_for_retry'
  | 'failed'
  | 'upstream_failed'

type Row = readonly [State, State, State]

const OK: Row[] = [
  ['none', 'none', 'none'],
  ['scheduled', 'none', 'none'],
  ['queued', 'none', 'none'],
  ['running', 'none', 'none'],
  ['success', 'scheduled', 'none'],
  ['success', 'running', 'none'],
  ['success', 'success', 'queued'],
  ['success', 'success', 'success'],
]
const FAIL: Row[] = [
  ...OK.slice(0, 6),
  ['success', 'up_for_retry', 'none'],
  ['success', 'running', 'none'],
  ['success', 'failed', 'upstream_failed'],
]

const OK_CAPTIONS = [
  'The scheduler creates the DAG run. No task has its upstreams done, so all are none.',
  'extract has no upstream: its dependencies are met, so it is scheduled.',
  'Limits allow it, so the scheduler hands extract to the executor: queued.',
  'A worker picks it up and runs it.',
  'extract succeeded, so load (all_success) is scheduled.',
  'load is queued and then running on a worker.',
  'load succeeded; report is queued.',
  'All three succeeded. The run is a success.',
]
const FAIL_CAPTIONS = [
  ...OK_CAPTIONS.slice(0, 6),
  'load fails. It has a retry left, so it waits in up_for_retry for retry_delay.',
  'The retry runs.',
  'The retry fails too. report can never meet all_success, so it is upstream_failed.',
]

export function rows(fail: boolean): Row[] {
  return fail ? FAIL : OK
}

export function captions(fail: boolean): string[] {
  return fail ? FAIL_CAPTIONS : OK_CAPTIONS
}

export function tone(s: State): string {
  if (s === 'success') return 'cat-4'
  if (s === 'failed' || s === 'upstream_failed') return 'cat-3'
  if (s === 'none') return 'cat-1 chip--faded'
  return 'cat-2'
}
