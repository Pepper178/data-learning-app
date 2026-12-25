// A small DAG in which the learner decides how the two loads end. The scheduler looks at every
// waiting task again and again: its trigger rule and the states of its direct upstream tasks
// decide whether it starts, is skipped, becomes upstream_failed or goes on waiting.
//
// Checked 2026-12-25 against Airflow 3.4:
// - the rules, and when each one is decided (some do not wait for all upstream tasks):
//   https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/ti_deps/deps/trigger_rule_dep.py
// - the state of a DAG run comes from its last tasks (leaves):
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export type End = 'success' | 'failed' | 'skipped'
export type Rule =
  | 'all_success'
  | 'all_done'
  | 'one_failed'
  | 'none_failed'
  | 'none_failed_min_one_success'
  | 'always'
export const RULES: readonly Rule[] = [
  'all_success',
  'all_done',
  'one_failed',
  'none_failed',
  'none_failed_min_one_success',
  'always',
]

export type TaskState = 'none' | 'running' | End | 'upstream_failed'
export type Verdict = 'wait' | 'run' | 'skipped' | 'upstream_failed'

const isDone = (s: TaskState) => s !== 'none' && s !== 'running'
const isFailed = (s: TaskState) => s === 'failed' || s === 'upstream_failed'

/** What the scheduler decides for a task, as soon as it can be decided. */
export function verdict(rule: Rule, ups: readonly TaskState[]): Verdict {
  const failed = ups.some(isFailed)
  const skipped = ups.some((u) => u === 'skipped')
  const done = ups.every(isDone)
  switch (rule) {
    case 'always':
      return 'run'
    case 'all_success':
      if (failed) return 'upstream_failed'
      if (skipped) return 'skipped'
      return done ? 'run' : 'wait'
    case 'all_done':
      return done ? 'run' : 'wait'
    case 'one_failed':
      if (failed) return 'run'
      return done ? 'skipped' : 'wait'
    case 'none_failed':
      if (failed) return 'upstream_failed'
      return done ? 'run' : 'wait'
    case 'none_failed_min_one_success':
      if (failed) return 'upstream_failed'
      if (!done) return 'wait'
      return ups.includes('success') ? 'run' : 'skipped'
  }
}

export const TASKS = ['extract', 'load_eu', 'load_us', 'report', 'publish', 'cleanup'] as const
export type Task = (typeof TASKS)[number]
export const UPSTREAM: Record<Task, readonly Task[]> = {
  extract: [],
  load_eu: ['extract'],
  load_us: ['extract'],
  report: ['load_eu', 'load_us'],
  publish: ['report'],
  cleanup: ['report'],
}
export const EDGES = TASKS.flatMap((t) => UPSTREAM[t].map((u) => [u, t] as const))

export interface GraphConfig {
  eu: End
  us: End
  /** The trigger rule of report. */
  rule: Rule
}
export type GraphState = Readonly<Record<Task, TaskState>>
export type GraphEvent = { type: 'decide' | 'end' | 'failReport' }

export const ruleOf = (c: GraphConfig, t: Task): Rule =>
  t === 'report' ? c.rule : t === 'cleanup' ? 'all_done' : 'all_success'
const verdictOf = (c: GraphConfig, s: GraphState, t: Task) =>
  verdict(
    ruleOf(c, t),
    UPSTREAM[t].map((u) => s[u]),
  )

export function runState(s: GraphState): 'running' | 'success' | 'failed' {
  if (!TASKS.every((t) => isDone(s[t]))) return 'running'
  return isFailed(s.publish) || isFailed(s.cleanup) ? 'failed' : 'success'
}

function why(c: GraphConfig, s: GraphState, t: Task, v: Verdict): string {
  const ups = UPSTREAM[t]
  if (ups.length === 0) return 'extract has no upstream task, so it starts.'
  const rule = ruleOf(c, t)
  const states = ups.map((u) => `${u} is ${s[u] === 'none' ? 'not started' : s[u]}`).join(', ')
  const early = ups.some((u) => !isDone(s[u]))
  const result = v === 'run' ? 'starts' : v === 'skipped' ? 'is skipped' : 'becomes upstream_failed'
  const extra =
    rule === 'always'
      ? ' always does not wait for anything.'
      : early
        ? ' No need to wait for the others.'
        : ''
  return `${t} (${rule}) ${result}: ${states}.${extra}`
}

function step(c: GraphConfig, s: GraphState, e: GraphEvent): Outcome<GraphState> | null {
  const withRun = (state: GraphState, note: string) => {
    const run = runState(state)
    const hidden = run === 'success' && TASKS.some((t) => isFailed(state[t]))
    return {
      state,
      note:
        run === 'running'
          ? note
          : `${note} The DAG run is ${run}, because only its last tasks count: publish is ${state.publish}, cleanup is ${state.cleanup}.${hidden ? ' The failure before them is easy to miss.' : ''}`,
    }
  }
  if (e.type === 'decide') {
    const decided = TASKS.filter((t) => s[t] === 'none' && verdictOf(c, s, t) !== 'wait')
    if (decided.length === 0) return null
    const state = { ...s }
    for (const t of decided) {
      const v = verdictOf(c, s, t)
      state[t] = v === 'run' ? 'running' : v === 'wait' ? 'none' : v
    }
    return withRun(state, decided.map((t) => why(c, s, t, verdictOf(c, s, t))).join(' '))
  }
  if (e.type === 'failReport')
    return s.report === 'running'
      ? withRun({ ...s, report: 'failed' }, 'report raises an error and has no retry left: failed.')
      : null
  const task = TASKS.find((t) => s[t] === 'running')
  if (!task) return null
  const end = task === 'load_eu' ? c.eu : task === 'load_us' ? c.us : 'success'
  return withRun(
    { ...s, [task]: end },
    end === 'skipped'
      ? `${task} finds nothing to load and skips itself: skipped.`
      : end === 'failed'
        ? `${task} raises an error and has no retry left: failed.`
        : `${task} ends: success.`,
  )
}

const RESULT: Partial<Record<TaskState, string>> = {
  running: 'It starts',
  skipped: 'It is skipped',
  upstream_failed: 'It becomes upstream_failed',
}

export function graphMachine(c: GraphConfig) {
  const base: Machine<GraphState, GraphEvent> = {
    initial: {
      extract: 'none',
      load_eu: 'none',
      load_us: 'none',
      report: 'none',
      publish: 'none',
      cleanup: 'none',
    },
    intro:
      'No task has a state yet. Step forward: the scheduler decides, tasks run and end, and the scheduler decides again.',
    step: (s, e) => step(c, s, e),
    next: (s) => {
      const type = (['decide', 'end'] as const).find((t) => step(c, s, { type: t }))
      return type ? { type } : null
    },
  }
  return predictOnce(base, {
    ask: (s, after) => {
      if (s.report !== 'none' || !(isDone(s.load_eu) || isDone(s.load_us))) return null
      const next = after({ type: 'decide' })
      const answer = next && RESULT[next.report]
      if (!answer) return null
      const early = !isDone(s.load_us) || !isDone(s.load_eu)
      return {
        text: `load_eu is ${s.load_eu}, load_us is ${s.load_us}. What happens to report with ${c.rule}?`,
        options: Object.values(RESULT),
        answer,
        why: early
          ? 'One load is enough to decide this rule, so the scheduler does not wait for the other.'
          : 'The scheduler looks only at the states of the direct upstream tasks.',
      }
    },
    decides: (e) => e.type === 'decide',
    place: 'graph',
  })
}

export const code = (rule: Rule) => [
  'extract >> [load_eu, load_us]',
  '[load_eu, load_us] >> report',
  'report >> [publish, cleanup]',
  '',
  '@task(trigger_rule=',
  `    "${rule}")`,
  'def report(): ...',
  '',
  '@task(trigger_rule="all_done")',
  'def cleanup(): ...',
]
