// Worked examples of the deduplication lesson; rows and amounts are examples.
// summary() percentiles are approximate:
// https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.summary.html

export interface Pay {
  order: string
  status: string
}

export const PAYMENTS: readonly Pay[] = [
  { order: 'o7', status: 'new' },
  { order: 'o7', status: 'new' },
  { order: 'o7', status: 'paid' },
  { order: 'o8', status: 'new' },
]

export type Copy = 'distinct' | 'dropDuplicates'

/** For each row, whether it stays. dropDuplicates is shown keeping the first; Spark may not. */
export function stays(method: Copy): boolean[] {
  const key = (p: Pay) => (method === 'distinct' ? `${p.order} ${p.status}` : p.order)
  return PAYMENTS.map((p, i) => PAYMENTS.findIndex((q) => key(q) === key(p)) === i)
}

export type Direction = 'ASC' | 'DESC'

export const ATTEMPTS = [
  { user: 'u1', at: '08:10' },
  { user: 'u1', at: '08:40' },
  { user: 'u1', at: '09:15' },
  { user: 'u2', at: '07:30' },
  { user: 'u2', at: '11:00' },
] as const

/** rn per row: its place among the rows of its user in the chosen direction. */
export function rowNumbers(direction: Direction): number[] {
  const sign = direction === 'ASC' ? 1 : -1
  return ATTEMPTS.map(
    (row) =>
      ATTEMPTS.filter((o) => o.user === row.user && sign * o.at.localeCompare(row.at) <= 0).length,
  )
}

export const ORDERS = [
  { customer: 'c1', amount: 20 },
  { customer: 'c2', amount: 40 },
  { customer: 'c1', amount: 30 },
] as const

export function aggregates(extra: number) {
  const rows = [...ORDERS, ...Array<(typeof ORDERS)[number]>(extra).fill(ORDERS[0])]
  return {
    count: rows.length,
    distinct: new Set(rows.map((r) => r.customer)).size,
    mean: rows.reduce((sum, r) => sum + r.amount, 0) / rows.length,
  }
}

export const AMOUNTS = [-40, 12, 18, 25, 30] as const

/** summary("count", "min", "25%", "max") of the amounts. */
export function profile(amounts: readonly number[]) {
  const sorted = [...amounts].sort((a, b) => a - b)
  return {
    count: sorted.length,
    min: sorted[0] ?? 0,
    quarter: sorted[Math.ceil(sorted.length * 0.25) - 1] ?? 0,
    max: sorted.at(-1) ?? 0,
  }
}
