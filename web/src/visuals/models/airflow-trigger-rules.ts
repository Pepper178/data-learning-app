// A downstream task with two upstream tasks. Given the upstream end states and the
// downstream trigger rule, what happens to the downstream task (Airflow 3.4 rules).
export type Up = 'success' | 'failed' | 'skipped'
export type Rule =
  | 'all_success'
  | 'all_done'
  | 'one_failed'
  | 'none_failed'
  | 'none_failed_min_one_success'
  | 'always'
export type Outcome = 'runs' | 'skipped' | 'upstream_failed'

export const RULES: readonly Rule[] = [
  'all_success',
  'all_done',
  'one_failed',
  'none_failed',
  'none_failed_min_one_success',
  'always',
]

export function decide(rule: Rule, ups: readonly Up[]): Outcome {
  const failed = ups.includes('failed')
  const success = ups.includes('success')
  switch (rule) {
    case 'all_success':
      return failed ? 'upstream_failed' : ups.every((u) => u === 'success') ? 'runs' : 'skipped'
    case 'one_failed':
      return failed ? 'runs' : 'skipped'
    case 'none_failed':
      return failed ? 'upstream_failed' : 'runs'
    case 'none_failed_min_one_success':
      return failed ? 'upstream_failed' : success ? 'runs' : 'skipped'
    case 'all_done':
    case 'always':
      return 'runs'
  }
}

export function note(rule: Rule, outcome: Outcome): string {
  const why: Record<Rule, string> = {
    all_success:
      'all_success needs every upstream to succeed; a skip spreads, a failure gives upstream_failed.',
    all_done:
      'all_done waits for every upstream to finish, whatever the result: right for cleanup.',
    one_failed: 'one_failed runs as soon as an upstream fails: right for an alert task.',
    none_failed: 'none_failed runs unless an upstream failed; skipped upstreams are fine.',
    none_failed_min_one_success:
      'none_failed_min_one_success also needs one success: right for a join after a branch.',
    always: 'always runs whatever happened upstream.',
  }
  return `The downstream task ${outcome === 'runs' ? 'runs' : `is ${outcome}`}. ${why[rule]}`
}
