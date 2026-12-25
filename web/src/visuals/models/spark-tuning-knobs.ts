// One job, run and measured again after each change: a join of orders (40 GB) with customers
// (60 MB), then a group by that shuffles 4 GB. A teaching model, not a benchmark; sizes are
// examples and partitions are taken as even except for the hot customer.
// Broadcast threshold and shuffle partitions: https://spark.apache.org/docs/latest/sql-performance-tuning.html
// AQE (merge toward 64 MB; a skewed partition is over 256 MB and over 5 times the median, and is
// split in shuffle joins only; a runtime switch to broadcast under 30 MB, which 60 MB is not):
// https://docs.databricks.com/aws/en/optimizations/aqe
// Pieces of a split partition aim at the average ordinary partition, but at least 64 MB:
// https://github.com/apache/spark/blob/v4.0.0/sql/core/src/main/scala/org/apache/spark/sql/execution/adaptive/OptimizeSkewedJoin.scala
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Threshold = '-1' | '10MB' | '100MB'
export type Partitions = 8 | 200 | 8000

export interface Settings {
  threshold: Threshold
  partitions: Partitions
  aqe: boolean
}

export const ORDERS_MB = 40 * 1024
export const CUSTOMERS_MB = 60
export const GROUP_MB = 4 * 1024
export const HOT_MB = 8 * 1024
export const TARGET_MB = 64

export interface Stage {
  name: 'join' | 'group by'
  shuffledMb: number
  /** Partitions the shuffle writes, and the size of an ordinary one. */
  written: number
  size: number
  /** The hot customer's partition, when there is one. */
  hot: number | null
  split: number
  tasks: number
  largest: number
}

function stage(name: Stage['name'], mb: number, s: Settings, hotMb: number): Stage {
  const written = s.partitions
  const size = (mb - hotMb) / written
  const hot = hotMb > 0 ? hotMb + size : null
  // AQE splits a partition only when it is both large and far above the median.
  const skewed = s.aqe && hot !== null && hot > 256 && hot > 5 * size
  const split = skewed ? Math.ceil(hot / Math.max(TARGET_MB, size)) : 0
  const merged = s.aqe && size < TARGET_MB
  const ordinary = hot === null ? written : written - 1
  const others = merged ? Math.max(1, Math.ceil((size * ordinary) / TARGET_MB)) : ordinary
  const largestOrdinary = merged ? (size * ordinary) / others : size
  const hotTask = hot === null ? 0 : split > 0 ? hot / split : hot
  return {
    name,
    shuffledMb: mb,
    written,
    size,
    hot,
    split,
    tasks: others + (hot === null ? 0 : Math.max(1, split)),
    largest: Math.max(largestOrdinary, hotTask),
  }
}

export const broadcasts = (t: Threshold) => t !== '-1' && CUSTOMERS_MB <= (t === '10MB' ? 10 : 100)

export function stages(s: Settings, skew: boolean): Stage[] {
  const join = broadcasts(s.threshold)
    ? []
    : [stage('join', ORDERS_MB + CUSTOMERS_MB, s, skew ? HOT_MB : 0)]
  return [...join, stage('group by', GROUP_MB, s, 0)]
}

export interface Measured {
  join: 'broadcast hash join' | 'sort-merge join'
  shuffledGb: number
  tasks: number
  largestMb: number
  verdict: 'spills to disk' | 'fine' | 'many tiny tasks'
}

export function measure(s: Settings, skew: boolean): Measured {
  const all = stages(s, skew)
  const largestMb = Math.round(Math.max(...all.map((st) => st.largest)))
  return {
    join: broadcasts(s.threshold) ? 'broadcast hash join' : 'sort-merge join',
    shuffledGb: Math.round(all.reduce((sum, st) => sum + st.shuffledMb, 0) / 1024),
    tasks: all.reduce((sum, st) => sum + st.tasks, 0),
    largestMb,
    verdict:
      largestMb > 1024
        ? 'spills to disk'
        : all.some((st) => st.shuffledMb / st.tasks < 16)
          ? 'many tiny tasks'
          : 'fine',
  }
}

export interface Run extends Measured {
  settings: Settings
  skew: boolean
  /** What differs from the run before. */
  changed: readonly string[]
}

export interface TuneState {
  settings: Settings
  skew: boolean
  runs: readonly Run[]
}

export type TuneEvent =
  { type: 'set'; settings: Partial<Settings> } | { type: 'skew' } | { type: 'run' }

function changes(a: Run | undefined, s: TuneState): string[] {
  if (!a) return []
  return [
    ...(a.settings.threshold === s.settings.threshold ? [] : ['threshold']),
    ...(a.settings.partitions === s.settings.partitions ? [] : ['partitions']),
    ...(a.settings.aqe === s.settings.aqe ? [] : ['AQE']),
    ...(a.skew === s.skew ? [] : ['data']),
  ]
}

/** True when the settings and data were not run last. */
export const pending = (s: TuneState) => s.runs.length === 0 || changes(s.runs.at(-1), s).length > 0

function step(s: TuneState, event: TuneEvent): Outcome<TuneState> | null {
  switch (event.type) {
    case 'set': {
      const settings = { ...s.settings, ...event.settings }
      if (JSON.stringify(settings) === JSON.stringify(s.settings)) return null
      return {
        state: { ...s, settings },
        note: 'Setting changed. Nothing has run with it yet: run and compare.',
      }
    }
    case 'skew':
      if (s.skew) return null
      return {
        state: { ...s, skew: true },
        note: `The data changes: one customer now has ${HOT_MB / 1024} GB of the orders. Run again.`,
      }
    case 'run': {
      if (!pending(s)) return null
      const m = measure(s.settings, s.skew)
      const changed = changes(s.runs.at(-1), s)
      return {
        state: { ...s, runs: [...s.runs, { ...m, settings: s.settings, skew: s.skew, changed }] },
        note:
          `Run ${s.runs.length + 1}: ${m.shuffledGb} GB shuffled, ${m.tasks} tasks, largest ${m.largestMb} MB, ${m.verdict}.` +
          (changed.length > 1
            ? ` ${changed.length} things changed at once, so you cannot tell which one did it.`
            : ''),
      }
    }
  }
}

export const TUNE: Machine<TuneState, TuneEvent> = {
  initial: { settings: { threshold: '10MB', partitions: 200, aqe: true }, skew: false, runs: [] },
  intro: 'Run the job first: tuning starts with a number to compare with.',
  step,
  next: (s) => (pending(s) ? { type: 'run' } : null),
}

export const MACHINE = predictOnce(TUNE, {
  ask: (s) =>
    s.runs.length > 0
      ? null
      : {
          text: `The threshold is ${s.settings.threshold}, customers is ${CUSTOMERS_MB} MB and the group by shuffles 4 GB. How much does this run shuffle in all?`,
          options: ['4 GB', '40 GB', '44 GB'],
          answer: `${measure(s.settings, s.skew).shuffledGb} GB`,
          why: 'A broadcast join shuffles nothing for the join; a sort-merge join shuffles both sides.',
        },
  decides: (e) => e.type === 'run',
  place: 'job',
})

/** At most 34 columns a line. */
export function code(s: Settings): string[] {
  return [
    'k = "spark.sql."',
    'spark.conf.set(k +',
    '  "autoBroadcastJoinThreshold",',
    `  "${s.threshold}")`,
    'spark.conf.set(k +',
    '  "shuffle.partitions",',
    `  "${s.partitions}")`,
    'spark.conf.set(',
    '  "spark.databricks.optimizer"',
    `  ".adaptive.enabled", "${s.aqe}")`,
    'daily = (orders',
    '  .join(customers, "customer_id")',
    '  .groupBy("order_day", "segment")',
    '  .agg(F.sum("amount")))',
  ]
}
