// A join of a 40 GB orders table with a 20 MB customers table, then a group by. A teaching
// model, not a benchmark. spark.sql.autoBroadcastJoinThreshold (10 MB by default, -1 turns it
// off) decides whether customers is broadcast; spark.sql.shuffle.partitions (200 by default)
// sets how many tasks each shuffle has, so 40 GB / partitions is the data per task. With
// Adaptive Query Execution on, Spark merges tiny shuffle partitions toward 64 MB each.
export type Threshold = '-1' | '10MB' | '32MB'

export interface Settings {
  threshold: Threshold
  partitions: number
  aqe: boolean
}

export interface Outcome {
  join: string
  shuffledGb: number
  tasks: number
  mbPerTask: number
  verdict: 'spills to disk' | 'fine' | 'too many tiny tasks'
}

const ORDERS_GB = 40
const CUSTOMERS_MB = 20
const AGG_SHUFFLE_GB = 4

export function code(s: Settings): string[] {
  return [
    'k = "spark.sql."',
    'spark.conf.set(k +',
    '  "autoBroadcastJoinThreshold",',
    `  "${s.threshold}")`,
    'spark.conf.set(k +',
    '  "shuffle.partitions",',
    `  "${s.partitions}")`,
    'daily = (orders',
    '  .join(customers, "customer_id")',
    '  .groupBy("order_day", "segment")',
    '  .agg(F.sum("amount")))',
  ]
}

function thresholdMb(t: Threshold) {
  return t === '-1' ? -1 : t === '10MB' ? 10 : 32
}

export function outcome(s: Settings): Outcome {
  const t = thresholdMb(s.threshold)
  const broadcast = t >= 0 && CUSTOMERS_MB <= t
  const shuffledGb = (broadcast ? 0 : ORDERS_GB) + AGG_SHUFFLE_GB
  const raw = (shuffledGb * 1024) / s.partitions
  const tasks = s.aqe && raw < 64 ? Math.max(1, Math.ceil((shuffledGb * 1024) / 64)) : s.partitions
  const mbPerTask = Math.round((shuffledGb * 1024) / tasks)
  const verdict =
    mbPerTask > 1024 ? 'spills to disk' : mbPerTask < 16 ? 'too many tiny tasks' : 'fine'
  return {
    join: broadcast ? 'broadcast hash join' : 'sort-merge join',
    shuffledGb,
    tasks,
    mbPerTask,
    verdict,
  }
}
