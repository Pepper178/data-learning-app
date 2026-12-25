// One hot key in a join of 100 GB of `orders` with 2 GB of `customers`: where its rows land,
// which tasks that gives, and what AQE or a salt changes. Partition numbers are Spark's real
// hash, the split is AQE's own algorithm (spark-aqe.ts, with links to the source), and the
// skew rule is the one in https://spark.apache.org/docs/latest/sql-performance-tuning.html
//
// Simplified on purpose: a task reads 50 MB per second and takes at least a second, tasks go
// to free cores in the order of their partition, and all other keys are spread evenly.
import type { Machine } from '../kit/sim'

import { median, SKEW_FACTOR, skewThreshold, splitSkewed, splitTarget } from './spark-aqe'
import { formatMb, plural } from './spark-cluster'
import { partitionOf, saltedPartitionOf, type Key } from './spark-hash'

export const PARTITIONS = 200
export const CORES = 50
/** 100 GB in input splits of 128 MB. */
export const MAPS = 800
export const ORDERS_MB = 100 * 1_024
export const CUSTOMERS_MB = 2 * 1_024
const MB_PER_S = 50
export const SALTS = 8
export const HOT_KEY = 7
/** spark.task.maxFailures */
export const MAX_ATTEMPTS = 4

export type Fix = 'none' | 'aqe' | 'salt'
export interface SkewConfig {
  /** Percent of all orders that belong to the hot customer. */
  share: number
  fix: Fix
}

export function formatSeconds(s: number): string {
  const whole = Math.round(s)
  return whole >= 60 ? `${Math.floor(whole / 60)} min ${whole % 60} s` : `${whole} s`
}

export const HOT_PARTITION = partitionOf(HOT_KEY, PARTITIONS)

/** Size of every shuffle partition of orders. */
export function sizes(c: SkewConfig): number[] {
  const hot = (ORDERS_MB * c.share) / 100
  const each = (ORDERS_MB - hot) / PARTITIONS
  const mb = Array.from({ length: PARTITIONS }, () => each)
  const add = (p: number, more: number) => {
    mb[p] = (mb[p] ?? 0) + more
  }
  if (c.fix === 'salt')
    for (let salt = 0; salt < SALTS; salt++)
      add(saltedPartitionOf(HOT_KEY, salt, PARTITIONS), hot / SALTS)
  else add(HOT_PARTITION, hot)
  return mb
}

export interface SkewTask {
  partition: number
  mb: number
  /** Which part of a split partition, from 1; 0 when the task reads all of it. */
  part: number
  seconds: number
}

export function tasksOf(c: SkewConfig): SkewTask[] {
  const all = sizes(c)
  const task = (partition: number, mb: number, part = 0) => ({
    partition,
    mb,
    part,
    seconds: Math.max(1, mb / MB_PER_S),
  })
  return all.flatMap((mb, p) => {
    if (c.fix !== 'aqe' || mb <= skewThreshold(all)) return [task(p, mb)]
    // The rows of the hot key come evenly from all map tasks.
    const block = mb / MAPS
    const parts = splitSkewed(
      Array.from({ length: MAPS }, () => block),
      splitTarget(all),
    )
    return parts.map((maps, i) => task(p, maps.length * block, parts.length > 1 ? i + 1 : 0))
  })
}

/** The time if the same data were spread evenly over the cores. */
export const EVEN = ORDERS_MB / MB_PER_S / CORES

export interface Timing {
  /** When the last task ends. */
  stage: number
  slowest: number
  /** Tasks that still run when all normal ones are done. Empty if the stage is balanced. */
  stragglers: SkewTask[]
  /** When the last normal task ends. */
  others: number
}

/** Every free core takes the next task. */
export function timing(tasks: readonly SkewTask[]): Timing {
  const free = Array.from({ length: CORES }, () => 0)
  const ends = tasks.map((t) => {
    const core = free.indexOf(Math.min(...free))
    const end = (free[core] ?? 0) + t.seconds
    free[core] = end
    return end
  })
  const stage = Math.max(...ends)
  const usual = median(tasks.map((t) => t.seconds))
  const big = tasks.filter((t) => t.seconds > usual * 2)
  return {
    stage,
    slowest: Math.max(...tasks.map((t) => t.seconds)),
    stragglers: stage > EVEN * 1.5 ? big : [],
    others: Math.max(...ends.filter((_, i) => (tasks[i]?.seconds ?? 0) <= usual * 2)),
  }
}

/** How much of customers the tasks read, over all of them. */
export function customersReadMb(c: SkewConfig): number {
  if (c.fix === 'salt') return CUSTOMERS_MB * SALTS
  return (tasksOf(c).length * CUSTOMERS_MB) / PARTITIONS
}

export type Phase = 'read' | 'measured' | 'planned' | 'waiting' | 'done' | 'failed'
export interface SkewState {
  phase: Phase
  attempts: number
  /** Time spent in attempts that failed. */
  lost: number
  prediction?: string | null
}
export type SkewEvent =
  { type: 'go' } | { type: 'fail' } | { type: 'predict'; value: string | null }

export function skewMachine(c: SkewConfig): Machine<SkewState, SkewEvent> {
  const tasks = tasksOf(c)
  const time = timing(tasks)
  const all = sizes(c)
  const late = time.stragglers.length
  const done = (s: SkewState) => ({
    state: { ...s, phase: 'done' as const },
    note:
      `The stage is done after ${formatSeconds(time.stage + s.lost)}. ` +
      (late > 0
        ? `The same data spread evenly would take about ${formatSeconds(EVEN)}.`
        : 'No core had to wait long for another.'),
  })
  return {
    initial: { phase: 'read', attempts: 1, lost: 0 },
    intro: `100 GB of orders join customers on customer_id. Customer c${HOT_KEY} has ${c.share}% of all orders. Press Forward to shuffle them.`,
    step(s, e) {
      switch (e.type) {
        case 'predict':
          if (s.phase !== 'planned' || s.prediction !== undefined) return null
          return { state: { ...s, prediction: e.value }, note: 'Step forward: the tasks run now.' }
        case 'fail': {
          if (s.phase !== 'waiting') return null
          const lost = s.lost + time.slowest
          if (s.attempts === MAX_ATTEMPTS)
            return {
              state: { ...s, phase: 'failed', lost },
              note: `Attempt ${MAX_ATTEMPTS} failed too. spark.task.maxFailures is ${MAX_ATTEMPTS}, so Spark gives up on the stage, and the job fails.`,
            }
          return {
            state: { ...s, attempts: s.attempts + 1, lost },
            note: `The task ran out of memory near its end. Spark starts it again from zero, as attempt ${s.attempts + 1}: the same data and the same long wait.`,
          }
        }
        case 'go':
          switch (s.phase) {
            case 'read':
              return {
                state: { ...s, phase: 'measured' },
                note:
                  c.fix === 'salt'
                    ? `Every order got a random salt from 0 to ${SALTS - 1}, and customers was copied ${SALTS} times. hash(customer_id, salt) sends c${HOT_KEY} to ${hotPartitions(c).length} partitions.`
                    : `One key always goes to one partition, so all of c${HOT_KEY} is in p${HOT_PARTITION}: ${formatMb(Math.max(...all))}. A normal partition has ${formatMb(median(all))}.`,
              }
            case 'measured':
              return {
                state: { ...s, phase: 'planned' },
                note:
                  c.fix !== 'aqe'
                    ? `One task per partition: ${tasks.length} tasks for ${CORES} cores.`
                    : tasks.length > PARTITIONS
                      ? `p${HOT_PARTITION} is over 256 MB and over ${SKEW_FACTOR} times the median, so AQE splits it into ${tasks.length - PARTITIONS + 1} tasks. Each reads the output of a few map tasks, and all of p${HOT_PARTITION} of customers.`
                      : `p${HOT_PARTITION} is not over ${SKEW_FACTOR} times the median, so AQE splits nothing.`,
              }
            case 'planned':
              return late > 0
                ? {
                    state: { ...s, phase: 'waiting' },
                    note: `After ${formatSeconds(time.others)} all normal tasks are done. ${CORES - late} of ${CORES} cores are idle and wait for ${plural(late, 'big task')}.`,
                  }
                : done(s)
            case 'waiting':
              return done(s)
            default:
              return null
          }
      }
    },
    next(s) {
      if (s.phase === 'done' || s.phase === 'failed') return null
      return s.phase === 'planned' && s.prediction === undefined ? null : { type: 'go' }
    },
  }
}

/** The partitions that hold rows of the hot customer. */
export const hotPartitions = (c: SkewConfig): number[] =>
  c.fix === 'salt'
    ? [
        ...new Set(
          Array.from({ length: SALTS }, (_, salt) => saltedPartitionOf(HOT_KEY, salt, PARTITIONS)),
        ),
      ]
    : [HOT_PARTITION]

const OPTIONS = {
  task: 'The biggest task',
  cores: 'All data shared by the cores',
  count: 'The number of partitions',
} as const

export function prediction(c: SkewConfig) {
  const time = timing(tasksOf(c))
  const one = time.stragglers.length > 0
  return {
    question: 'what will decide how long the stage takes?',
    options: Object.values(OPTIONS),
    answer: one ? OPTIONS.task : OPTIONS.cores,
    why: one
      ? `The slowest task ran ${formatSeconds(time.slowest)}, and a stage ends with its last task. Compare max with median in the task summary.`
      : `The biggest task took ${formatSeconds(time.slowest)} of ${formatSeconds(time.stage)}. The cores share the work well, so 100 GB over 50 cores sets the time.`,
  }
}

export function code(c: SkewConfig): string[] {
  if (c.fix === 'salt')
    return [
      `N = ${SALTS}`,
      'big = orders.withColumn("salt",',
      '  (F.rand() * N).cast("int"))',
      'small = customers.crossJoin(',
      '  spark.range(N).toDF("salt"))',
      'big.join(small,',
      '  ["customer_id", "salt"])',
    ]
  return [
    '# spark-defaults.conf',
    'spark.sql.adaptive',
    `  .skewJoin.enabled  ${c.fix === 'aqe'}`,
    '',
    '# job.py',
    'orders.join(customers,',
    '  "customer_id")',
  ]
}

// Learn step 1: waves of tasks.

export const WAVE_CORES = 3
export function waves(partitions: number): number[][] {
  return Array.from({ length: Math.ceil(partitions / WAVE_CORES) }, (_, w) =>
    Array.from({ length: WAVE_CORES }, (_, i) => w * WAVE_CORES + i).filter((t) => t < partitions),
  )
}

// Learn step 3: the example stage, minute by minute.

export const STAGE_TASKS = [
  { name: 'Task 0', mb: 6.2 * 1_024, minutes: 6 },
  { name: 'Task 1', mb: 41, minutes: 0.1 },
  { name: 'Task 2', mb: 39, minutes: 0.1 },
  { name: 'Task 3', mb: 40, minutes: 0.1 },
] as const

// Learn step 4: one key, one partition.

export const ROWS: readonly Key[] = [12, 12, 12, 12, 12, 12, null, null, null, 1, 2, 4, 5, 7, 8, 35]

// Learn step 5: three stages in the Spark UI.

export type StageKind = 'skewed' | 'healthy' | 'big'
export interface Summary {
  rows: { metric: string; median: string; max: string }[]
  skewed: boolean
  text: string
}
export const SUMMARIES: Record<StageKind, Summary> = {
  skewed: {
    rows: [
      { metric: 'Duration', median: '4 s', max: '9 min' },
      { metric: 'Shuffle read', median: '40 MB', max: '6.2 GB' },
      { metric: 'Spill (disk)', median: '0', max: '3.8 GB' },
    ],
    skewed: true,
    text: 'Skew. Half of the tasks took 4 s or less, but one took 9 min and read 150 times the median. Count the rows per key next.',
  },
  healthy: {
    rows: [
      { metric: 'Duration', median: '14 s', max: '21 s' },
      { metric: 'Shuffle read', median: '130 MB', max: '155 MB' },
      { metric: 'Spill (disk)', median: '0', max: '0' },
    ],
    skewed: false,
    text: 'Healthy. The slowest task is close to the median, and nothing spills.',
  },
  big: {
    rows: [
      { metric: 'Duration', median: '6 min', max: '7 min' },
      { metric: 'Shuffle read', median: '3.0 GB', max: '3.2 GB' },
      { metric: 'Spill (disk)', median: '1.9 GB', max: '2.1 GB' },
    ],
    skewed: false,
    text: 'Not skew: every task is slow in the same way. The partitions are too big, so raise spark.sql.shuffle.partitions.',
  },
}

// Learn step 6: which fix fits which job.

export type Job = 'small' | 'big' | 'nulls' | 'aggregate'
export const FIXES = ['AQE skew join', 'Broadcast', 'Split off null keys', 'Salt'] as const
export const VERDICTS: Record<
  Job,
  {
    label: string
    fits: Record<(typeof FIXES)[number], string>
    first: (typeof FIXES)[number]
    text: string
  }
> = {
  small: {
    label: 'Join with 200 MB',
    first: 'Broadcast',
    fits: {
      'AQE skew join': 'works, still shuffles',
      Broadcast: 'no shuffle at all',
      'Split off null keys': 'no null keys here',
      Salt: 'works, more code',
    },
    text: '200 MB is over the 10 MB limit, so ask for it: join(broadcast(sellers), …). Then orders is never shuffled, and no partition can grow.',
  },
  big: {
    label: 'Join with 40 GB',
    first: 'AQE skew join',
    fits: {
      'AQE skew join': 'on by default',
      Broadcast: 'too big to copy',
      'Split off null keys': 'no null keys here',
      Salt: 'if AQE is not enough',
    },
    text: 'AQE splits the hot partition by itself. Check that the plan says SortMergeJoin(skew=true).',
  },
  nulls: {
    label: 'Left join, 20% null keys',
    first: 'Split off null keys',
    fits: {
      'AQE skew join': 'splits, still shuffles',
      Broadcast: 'too big to copy',
      'Split off null keys': 'they match nothing',
      Salt: 'works, more code',
    },
    text: 'Null never equals anything. Keep those rows out of the join and union them back.',
  },
  aggregate: {
    label: 'collect_list per key',
    first: 'Salt',
    fits: {
      'AQE skew join': 'joins only',
      Broadcast: 'there is no join',
      'Split off null keys': 'no null keys here',
      Salt: 'two passes: key + salt, key',
    },
    text: 'All rows of the key must meet in the end. Aggregating by key and salt first makes the parts smaller. For sum or count, partial aggregation already does this.',
  },
}

// Learn step 7: salting ten rows.

export const SALT_STEPS = [1, 2, 4] as const
export const SALT_ROWS = 8
/** Rows of c12 with salt 0, 1, 2 …, and the partition each one lands in. */
export function salted(n: number): { row: number; salt: number; partition: number }[] {
  return Array.from({ length: SALT_ROWS }, (_, row) => {
    const salt = row % n
    return { row, salt, partition: saltedPartitionOf(12, salt, PARTITIONS) }
  })
}
