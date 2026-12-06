// A bulk fix marked 2 million orders as refunded after the last ANALYZE; the statistics still
// say about 2,000 are. With them the planner picks a nested loop. Timings are examples.
export type Stats = 'stale' | 'fresh'

export interface PlanNode {
  node: string
  est: number
  actual: number
  loops?: number
  depth: number
}

export const QUERY =
  "SELECT c.country, count(*) FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.status = 'refunded' GROUP BY c.country"

const ORDERS = 2_000_000
const CUSTOMERS = 10_000_000

export function plan(stats: Stats): PlanNode[] {
  return stats === 'stale'
    ? [
        { node: 'HashAggregate', est: 40, actual: 42, depth: 0 },
        { node: 'Nested Loop', est: 2_000, actual: ORDERS, depth: 1 },
        { node: 'Bitmap Heap Scan on orders (status)', est: 2_000, actual: ORDERS, depth: 2 },
        { node: 'Index Scan on customers (pkey)', est: 1, actual: 1, loops: ORDERS, depth: 2 },
      ]
    : [
        { node: 'HashAggregate', est: 40, actual: 42, depth: 0 },
        { node: 'Hash Join', est: 1_950_000, actual: ORDERS, depth: 1 },
        { node: 'Seq Scan on customers', est: CUSTOMERS, actual: CUSTOMERS, depth: 2 },
        { node: 'Hash', est: 1_950_000, actual: ORDERS, depth: 2 },
        { node: 'Bitmap Heap Scan on orders (status)', est: 1_950_000, actual: ORDERS, depth: 3 },
      ]
}

export const SECONDS: Record<Stats, number> = { stale: 140, fresh: 11 }

/** How far the estimate on the orders scan is from the actual rows (a factor, ≥ 1). */
export function misestimate(stats: Stats): number {
  const scan = plan(stats).find((n) => n.node.startsWith('Bitmap Heap Scan on orders'))
  if (!scan) return 1
  return Math.max(scan.est, scan.actual) / Math.min(scan.est, scan.actual)
}

export function formatRows(n: number): string {
  return n.toLocaleString('en-US')
}

export function note(stats: Stats): string {
  return stats === 'stale'
    ? 'The statistics say about 2,000 orders are refunded, so a nested loop over 2,000 rows looks cheapest. It runs the inner index scan 2 million times instead.'
    : 'After ANALYZE the planner expects about 2 million rows. It hashes them once and joins them in one pass over customers.'
}
