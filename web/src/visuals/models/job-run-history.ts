// Twelve runs of one job, in minutes. The latest run is judged against the median of the eleven
// before it: one slow run is an outlier to inspect; a steady climb is a trend (often growing
// data); a jump that stays is a step change (often a deploy or a source change). Run durations
// are in the job's run history and in system.lakeflow.job_run_timeline.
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
