// Twelve runs of one job, in minutes. The latest run is judged against the median of the eleven
// before it: one slow run is an outlier to inspect; a steady climb is a trend (often growing
// data); a jump that stays is a step change (often a deploy or a source change). Run durations
// are in the job's run history and in system.lakeflow.job_run_timeline.
// Run history, the matrix and task details: https://docs.databricks.com/aws/en/jobs/monitor
// System tables split runs into rows at each clock hour:
// https://docs.databricks.com/aws/en/admin/system-tables/jobs
// Task names, durations and row counts are example values.
import { predictOnce } from './predict-once'

export type Pattern = 'spike' | 'trend' | 'step'

export const RUNS: Record<Pattern, number[]> = {
  spike: [20, 21, 19, 22, 20, 21, 20, 19, 21, 20, 21, 47],
  trend: [18, 19, 20, 21, 23, 24, 26, 27, 29, 31, 33, 35],
  step: [20, 21, 19, 20, 21, 20, 34, 35, 33, 34, 35, 34],
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2
}

export interface Verdict {
  baseline: number
  latest: number
  change: number
  kind: string
  next: string
}

export function judge(p: Pattern): Verdict {
  const runs = RUNS[p]
  const latest = runs[runs.length - 1] ?? 0
  const baseline = median(runs.slice(0, -1))
  const change = Math.round(((latest - baseline) / baseline) * 100)
  if (p === 'spike')
    return {
      baseline,
      latest,
      change,
      kind: 'one-off outlier',
      next: 'Open this run: find which task got slow, and whether its input grew that day',
    }
  if (p === 'trend')
    return {
      baseline,
      latest,
      change,
      kind: 'steady trend',
      next: 'Each run is a little slower: check data growth and plan tuning before it breaks a deadline',
    }
  return {
    baseline,
    latest,
    change,
    kind: 'step change',
    next: 'Runs jumped at run 7 and stayed: compare with what changed then, such as a deploy or a new source',
  }
}

export const CODE = [
  'USE CATALOG system;',
  'SELECT run_id,',
  '  timestampdiff(MINUTE,',
  '    min(period_start_time),',
  '    max(period_end_time)) AS mins',
  'FROM lakeflow.job_run_timeline',
  "WHERE job_id = '123'",
  'GROUP BY run_id',
  'ORDER BY min(period_start_time);',
]

export interface TaskTime {
  task: string
  usual: number
  latest: number
}

export interface Evidence {
  attempts: number
  /** Input rows in millions, usual and in the latest run. */
  usualRows: number
  rows: number
  /** Whether the task's code was deployed since the baseline runs. */
  deployed: boolean
}

/** Minutes of the tasks that never change; transform takes the rest of a run. */
const STEADY = 4

export const EVIDENCE: Record<Pattern, Evidence> = {
  spike: { attempts: 1, usualRows: 10, rows: 33, deployed: false },
  trend: { attempts: 1, usualRows: 10, rows: 17, deployed: false },
  step: { attempts: 1, usualRows: 10, rows: 10, deployed: true },
}

/** The latest run split into its tasks: only transform differs from a usual run. */
export function taskTimes(p: Pattern): TaskTime[] {
  const { baseline, latest } = judge(p)
  return [
    { task: 'ingest', usual: STEADY, latest: STEADY },
    { task: 'transform', usual: baseline - 2 * STEADY, latest: latest - 2 * STEADY },
    { task: 'publish', usual: STEADY, latest: STEADY },
  ]
}

export const slowest = (p: Pattern) =>
  taskTimes(p).reduce((a, b) => (b.latest - b.usual > a.latest - a.usual ? b : a))

/** What the evidence of the slow task points to. */
export function cause(e: Evidence): string {
  if (e.attempts > 1) return 'a failed attempt and its retry'
  if (e.rows > e.usualRows * 1.2)
    return `${(e.rows / e.usualRows).toFixed(1)} times the usual input rows`
  if (e.deployed) return 'a code change: the same rows now take longer'
  return 'nothing here yet: open its Spark UI or query profile'
}

export const FIX: Record<Pattern, string> = {
  spike: 'One big day. Check where the extra rows came from before changing the job.',
  trend: 'The table keeps growing. Read only new data, or plan tuning before a deadline is missed.',
  step: 'Compare the deploy of run 7 with the version before it, and roll back if needed.',
}

export interface DrillState {
  pattern: Pattern
  /** 0 the runs, 1 the tasks of the latest run, 2 the slow task, 3 the cause. */
  level: 0 | 1 | 2 | 3
}

export type DrillEvent = { type: 'open' } | { type: 'set'; pattern: Pattern }

const OPTIONS = ['more input rows than usual', 'the same input rows as usual']

export const DRILL = predictOnce<DrillState, DrillEvent>(
  {
    initial: { pattern: 'spike', level: 0 },
    intro: 'Start with the history: the latest run is far from the baseline. Step forward.',
    step: (s, event) => {
      if (event.type === 'set')
        return event.pattern === s.pattern
          ? null
          : { state: { pattern: event.pattern, level: 0 }, note: 'Another history. Step forward.' }
      if (s.level === 3) return null
      const level = (s.level + 1) as DrillState['level']
      const slow = slowest(s.pattern)
      const e = EVIDENCE[s.pattern]
      const note =
        level === 1
          ? `Open the latest run: ${slow.task} took ${slow.latest} minutes, usually ${slow.usual}. The other tasks look as usual.`
          : level === 2
            ? `Open ${slow.task}: ${e.attempts} attempt, ${e.rows} million input rows against ${e.usualRows} million usually.`
            : `The evidence points to ${cause(e)}.`
      return { state: { ...s, level }, note }
    },
    next: (s) => (s.level === 3 ? null : { type: 'open' }),
  },
  {
    place: 'run',
    ask: (s) =>
      s.level < 2
        ? {
            text: 'What will the slow task show?',
            options: OPTIONS,
            answer: OPTIONS[EVIDENCE[s.pattern].rows > EVIDENCE[s.pattern].usualRows ? 0 : 1] ?? '',
            why: 'The shape of the history is a hint, and the task evidence confirms it.',
          }
        : null,
    decides: (event, s) => event.type === 'open' && s.level === 1,
  },
)
