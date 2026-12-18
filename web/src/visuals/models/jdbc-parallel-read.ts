// How Spark splits a JDBC read. From the Spark JDBC data source docs: with partitionColumn,
// lowerBound, upperBound and numPartitions set, Spark runs numPartitions queries, one per
// range, over up to numPartitions connections. The bounds only set the stride: the first range
// also takes every value below it (and NULLs), the last every value above it, so no row is
// filtered out. Without partitionColumn, one query reads the whole table over one connection.
export type Bounds = 'match' | 'narrow'

export interface Settings {
  partitioned: boolean
  numPartitions: number
  bounds: Bounds
}

export interface Part {
  where: string
  rows: number
}

export interface Outcome {
  connections: number
  rows: number
  /** Share of all rows in the biggest partition, 0..1. */
  biggest: number
}

/** order_id runs from 1 to 1,000,000 with no gaps. */
export const TOTAL = 1_000_000
const MIN_ID = 1

function upperOf(b: Bounds) {
  return b === 'match' ? TOTAL : 100_000
}

export function code(s: Settings): string[] {
  const base = [
    'orders = (spark.read.format("jdbc")',
    '  .option("url", jdbc_url)',
    '  .option("dbtable", "sales.orders")',
  ]
  if (!s.partitioned) return [...base, '  .load())']
  return [
    ...base,
    '  .option("partitionColumn", "order_id")',
    '  .option("lowerBound", "1")',
    `  .option("upperBound", "${upperOf(s.bounds)}")`,
    `  .option("numPartitions", "${s.numPartitions}")`,
    '  .load())',
  ]
}

const fmt = (n: number) => n.toLocaleString('en-US')

/** Rows with order_id in [from, to), clipped to the real ids. */
function count(from: number, to: number) {
  const lo = Math.max(from, MIN_ID)
  const hi = Math.min(to, TOTAL + 1)
  return Math.max(0, hi - lo)
}

export function parts(s: Settings): Part[] {
  if (!s.partitioned) return [{ where: 'whole table', rows: TOTAL }]
  const lower = 1
  const upper = upperOf(s.bounds)
  const n = s.numPartitions
  // Spark: stride = upperBound / n - lowerBound / n, in whole numbers.
  const stride = Math.floor(upper / n) - Math.floor(lower / n)
  const out: Part[] = []
  for (let i = 0; i < n; i++) {
    const from = lower + i * stride
    const to = lower + (i + 1) * stride
    if (i === 0) out.push({ where: `order_id < ${fmt(to)} or NULL`, rows: count(-Infinity, to) })
    else if (i === n - 1)
      out.push({ where: `order_id >= ${fmt(from)}`, rows: count(from, Infinity) })
    else out.push({ where: `${fmt(from)} ≤ order_id < ${fmt(to)}`, rows: count(from, to) })
  }
  return out
}

export function outcome(s: Settings): Outcome {
  const p = parts(s)
  const rows = p.reduce((n, x) => n + x.rows, 0)
  const biggest = Math.max(...p.map((x) => x.rows)) / rows
  return { connections: p.length, rows, biggest }
}
