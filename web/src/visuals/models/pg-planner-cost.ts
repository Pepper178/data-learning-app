// The planner's cost arithmetic for the example tables, with PostgreSQL 17's default constants.
// Checked against https://www.postgresql.org/docs/17/runtime-config-query.html and the source,
// branch REL_17_STABLE: costsize.c (index_pages_fetched, cost_index, cost_bitmap_heap_scan,
// final_cost_hashjoin, cost_tuplesort) and selfuncs.c (genericcostestimate, btcostestimate).
//
// Simplified on purpose: one filter or join column, no parallel plans, no Memoize node, no sort
// spill, and no startup cost shown. A single index lookup still comes to the well-known 8.45.
export const SEQ_PAGE = 1
export const RANDOM_PAGE = 4
const CPU_TUPLE = 0.01
const CPU_INDEX_TUPLE = 0.005
const CPU_OPERATOR = 0.0025
/** effective_cache_size, 4 GB, in pages. */
const CACHE_PAGES = 524_288
const WORK_MEM = 4 * 1024 * 1024
const HASH_MEM_MULTIPLIER = 2

/** Example sizes: 400-byte orders (8 GB) and 100-byte customers (1 GB). */
export const ORDERS = { rows: 20_000_000, pages: 1_000_000, indexPages: 54_800, height: 2 }
export const CUSTOMERS = { rows: 10_000_000, pages: 125_000, indexPages: 27_400, height: 2 }
const TOTAL_PAGES = ORDERS.pages + CUSTOMERS.pages

/** Mackert and Lohman: distinct page reads for `tuples` random fetches, with a cache. */
export function pagesFetched(tuples: number, T: number, indexPages: number): number {
  const b = Math.max(1, Math.ceil((CACHE_PAGES * T) / (TOTAL_PAGES + indexPages)))
  const plain = (2 * T * tuples) / (2 * T + tuples)
  if (T <= b) return plain >= T ? T : Math.ceil(plain)
  const lim = (2 * T * b) / (2 * T - b)
  return Math.ceil(tuples <= lim ? plain : b + ((tuples - lim) * (T - b)) / T)
}

const descent = (t: { rows: number; height: number }) =>
  Math.ceil(Math.log2(t.rows)) * CPU_OPERATOR + (t.height + 1) * 50 * CPU_OPERATOR

/** One lookup of customers by primary key, when it runs `loops` times. */
export function lookupCost(loops: number): number {
  const { pages, indexPages } = CUSTOMERS
  const io =
    ((pagesFetched(loops, indexPages, indexPages) + pagesFetched(loops, pages, indexPages)) *
      RANDOM_PAGE) /
    loops
  return io + descent(CUSTOMERS) + CPU_INDEX_TUPLE + CPU_OPERATOR + CPU_TUPLE
}

const seqScan = (t: { rows: number; pages: number }) => t.pages * SEQ_PAGE + t.rows * CPU_TUPLE

/** `outer` orders, each looked up in customers. Without an index, each loop scans the table. */
export function nestedLoopCost(outer: number, index = true): number {
  const inner = index ? lookupCost(outer) : seqScan(CUSTOMERS) + CUSTOMERS.rows * CPU_OPERATOR
  return outer * (inner + CPU_TUPLE)
}

/** Hash the orders, then probe with every customer. */
export function hashJoinCost(build: number): number {
  const pages = (rows: number) => Math.ceil((rows * 32) / 8192)
  const spills = build * 40 > WORK_MEM * HASH_MEM_MULTIPLIER
  return (
    seqScan(CUSTOMERS) +
    build * (CPU_OPERATOR + CPU_TUPLE) +
    CUSTOMERS.rows * CPU_OPERATOR +
    build * CPU_TUPLE +
    (spills ? 2 * (pages(build) + pages(CUSTOMERS.rows)) * SEQ_PAGE : 0)
  )
}

/** Walk customers in key order through its index, next to the orders sorted on the same key. */
export function mergeJoinCost(orders: number, sorted: boolean, index = true): number {
  const sort = (n: number) => n * Math.max(1, Math.log2(n)) * 2 * CPU_OPERATOR + n * CPU_OPERATOR
  const { rows, pages, indexPages } = CUSTOMERS
  const inner = index
    ? pages * SEQ_PAGE + indexPages * RANDOM_PAGE + rows * (CPU_INDEX_TUPLE + CPU_TUPLE)
    : seqScan(CUSTOMERS) + sort(rows)
  return inner + (sorted ? 0 : sort(orders)) + rows * CPU_OPERATOR + orders * CPU_TUPLE
}

// ---------- One table: how to read `matched` orders ----------

export type Scan = 'Index Scan' | 'Bitmap Heap Scan' | 'Seq Scan'

/** `correlation` is pg_stats.correlation of the filter column: 1 = stored in its order. */
export function scanCosts(
  matched: number,
  randomPage = RANDOM_PAGE,
  correlation = 0,
): Record<Scan, number> {
  const { rows, pages, indexPages } = ORDERS
  const share = matched / rows
  const cpu = matched * CPU_TUPLE
  const index =
    Math.ceil(share * indexPages) * randomPage +
    matched * (CPU_INDEX_TUPLE + CPU_OPERATOR) +
    descent(ORDERS)
  const worst = pagesFetched(matched, pages, indexPages) * randomPage
  const best = randomPage + (Math.ceil(share * pages) - 1) * SEQ_PAGE
  const heap = Math.min(pages, Math.ceil((2 * pages * matched) / (2 * pages + matched)))
  const perPage =
    heap >= 2 ? randomPage - (randomPage - SEQ_PAGE) * Math.sqrt(heap / pages) : randomPage
  return {
    'Index Scan': index + worst + correlation ** 2 * (best - worst) + cpu,
    // Building the bitmap adds 0.1 × cpu_operator_cost per row; each row is checked again.
    'Bitmap Heap Scan':
      index + 0.1 * CPU_OPERATOR * matched + heap * perPage + cpu + matched * CPU_OPERATOR,
    'Seq Scan': pages * SEQ_PAGE + rows * (CPU_TUPLE + CPU_OPERATOR),
  }
}

export function cheapest<K extends string>(costs: Record<K, number>): K {
  const names = Object.keys(costs) as K[]
  return names.reduce((best, k) => (costs[k] < costs[best] ? k : best))
}
