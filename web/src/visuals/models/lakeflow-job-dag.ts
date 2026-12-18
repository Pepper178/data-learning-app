// A six-task Lakeflow job. From the Databricks docs: a task runs when its Run if condition holds
// (default All succeeded); unmet conditions mark it Upstream failed (All succeeded and friends)
// or Excluded (At least one failed, All failed); an If/else task picks a branch and the tasks on
// the branch not taken are excluded; excluded counts as success upstream; tasks are not retried
// unless a retry policy is set; a repair re-runs unsuccessful tasks and the tasks that depend on
// them.
export type Scenario = 'ok' | 'ingest' | 'empty' | 'dash'
export type State = 'succeeded' | 'failed' | 'upstream failed' | 'excluded' | 'retried, succeeded'

export interface Task {
  key: string
  kind: string
  deps: string[]
}

export const TASKS: Task[] = [
  { key: 'ingest', kind: 'Pipeline task', deps: [] },
  { key: 'count', kind: 'Notebook task, sets n', deps: ['ingest'] },
  { key: 'has_rows', kind: 'If/else: n > 0', deps: ['count'] },
  { key: 'per_region', kind: 'For each: eu, us, apac', deps: ['has_rows (true)'] },
  { key: 'refresh_dash', kind: 'Dashboard task', deps: ['per_region'] },
  { key: 'alert_on_fail', kind: 'Run if: At least one failed', deps: ['ingest', 'refresh_dash'] },
]

export function states(s: Scenario, retry: boolean): Record<string, State> {
  const all = (st: State): Record<string, State> =>
    Object.fromEntries(TASKS.map((t) => [t.key, st]))
  if (s === 'ingest' && !retry) {
    return {
      ...all('upstream failed'),
      ingest: 'failed',
      alert_on_fail: 'succeeded',
    }
  }
  const base: Record<string, State> = { ...all('succeeded'), alert_on_fail: 'excluded' }
  if (s === 'ingest') return { ...base, ingest: 'retried, succeeded' }
  if (s === 'empty') return { ...base, per_region: 'excluded', refresh_dash: 'excluded' }
  if (s === 'dash') return { ...base, refresh_dash: 'failed', alert_on_fail: 'succeeded' }
  return base
}

const ran = (st: State) => st === 'succeeded' || st === 'failed' || st === 'retried, succeeded'

/** Tasks a repair would re-run: unsuccessful ones and everything downstream of them. */
export function repairSet(st: Record<string, State>): string[] {
  const out = new Set(
    TASKS.filter((t) => st[t.key] === 'failed' || st[t.key] === 'upstream failed').map(
      (t) => t.key,
    ),
  )
  for (const t of TASKS) {
    if (t.deps.some((d) => out.has(d.split(' ')[0] ?? d))) out.add(t.key)
  }
  return TASKS.map((t) => t.key).filter((k) => out.has(k))
}

export function counts(st: Record<string, State>) {
  const v = Object.values(st)
  return { ran: v.filter(ran).length, notRun: v.filter((x) => !ran(x)).length }
}

export function code(retry: boolean): string[] {
  return [
    '# task ingest',
    `max_retries: ${retry ? 1 : 0}`,
    '# task has_rows (If/else)',
    'condition_task:',
    '  op: GREATER_THAN',
    '  left: "{{tasks.count.values.n}}"',
    '  right: "0"',
    '# task per_region',
    'depends_on:',
    '  - task_key: has_rows',
    '    outcome: "true"',
    '# task alert_on_fail',
    'run_if: AT_LEAST_ONE_FAILED',
  ]
}

/** Line to highlight for the scenario (index into code()). */
export function focusLine(s: Scenario): number {
  if (s === 'ingest') return 1
  if (s === 'empty') return 10
  if (s === 'dash') return 12
  return 4
}

export function why(s: Scenario, retry: boolean): string {
  if (s === 'ok')
    return 'Every task succeeds. has_rows is true, so per_region runs. alert_on_fail is excluded: its Run if needs a failure and none happened'
  if (s === 'ingest' && retry)
    return 'ingest fails once, then its one retry succeeds, so the rest of the job runs as normal and nothing needs repair'
  if (s === 'ingest')
    return 'ingest fails with no retry policy. Everything after it is marked Upstream failed. alert_on_fail runs because one dependency failed'
  if (s === 'empty')
    return 'count finds no new rows, so has_rows takes the false branch. per_region and refresh_dash are excluded, which is not a failure, so alert_on_fail is excluded too'
  return 'refresh_dash fails. alert_on_fail runs. A repair re-runs only refresh_dash and the task after it; the earlier tasks keep their results'
}
