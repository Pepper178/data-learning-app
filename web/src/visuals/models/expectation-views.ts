// Worked examples of the data quality lesson; rows and counts are examples. Adding a CHECK
// constraint verifies the existing rows first: https://docs.databricks.com/aws/en/tables/constraints

export const ORDERS = [
  { id: 'o1', currency: 'VND', amount: 90 },
  { id: 'o2', currency: null, amount: 40 },
  { id: 'o3', currency: 'USD', amount: 2500 },
  { id: null, currency: 'USD', amount: 15 },
] as const

export type Order = (typeof ORDERS)[number]
export type Condition = 'currency IS NOT NULL' | 'amount < 1000'

export const holds = (rule: Condition, o: Order) =>
  rule === 'amount < 1000' ? o.amount < 1000 : o.currency !== null

export const RULES = {
  has_id: (o: Order) => o.id !== null,
  has_currency: (o: Order) => o.currency !== null,
} as const

/** expect_all_or_drop: a row that breaks any rule of the dict is dropped. */
export function expectAll(names: readonly (keyof typeof RULES)[]) {
  return {
    kept: ORDERS.filter((o) => names.every((n) => RULES[n](o))).length,
    failed: names.map((n) => ({ name: n, count: ORDERS.filter((o) => !RULES[n](o)).length })),
  }
}

export function addCheck(totals: readonly number[]) {
  const bad = totals.filter((t) => !(t > 0))
  return { added: bad.length === 0, bad }
}

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

export const warnCounts = (changed: boolean) =>
  DAYS.map((day, i) => ({ day, failed: changed && i >= 3 ? 430 + 10 * i : 3 + (i % 2) }))
