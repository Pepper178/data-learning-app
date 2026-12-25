// Small models for the Learn steps on indexes. Checked against
// https://www.postgresql.org/docs/17/btree.html (page layout, fillfactor),
// .../sql-createindex.html, .../indexes-partial.html, .../indexes-expressional.html,
// .../storage-hot.html, .../brin.html, .../gin.html and nbtree.h (BTREE_DEFAULT_FILLFACTOR 90,
// BTREE_NONLEAF_FILLFACTOR 70).
import type { Machine } from '../kit/sim'

// ---------- The height of a B-tree ----------

/** Bytes for entries on an 8 kB index page, after page header and special space. */
const USABLE = 8152
/** A bigint key: 16-byte entry and 4-byte line pointer. */
const ENTRY = 20
const PER_LEAF = Math.floor((USABLE * 0.9) / ENTRY)
const PER_INTERNAL = Math.floor((USABLE * 0.7) / ENTRY)

export const HEIGHT_ROWS = [100, 10_000, 1_000_000, 30_000_000, 1_000_000_000] as const

/** Pages per level, the root first. */
export function levels(rows: number): number[] {
  const result = [Math.ceil(rows / PER_LEAF)]
  while ((result[0] ?? 1) > 1) result.unshift(Math.ceil((result[0] ?? 1) / PER_INTERNAL))
  return result
}

// ---------- Which scan for how many rows ----------

/** Share of the table that matches, in percent. */
export const SHARES = [0.00001, 0.01, 0.1, 1, 5, 20, 50] as const

// ---------- Partial, expression, covering ----------

export type Variant = 'partial' | 'expression' | 'covering'

interface TriedQuery {
  label: string
  sql: readonly string[]
  plan: string
  uses: boolean
  why: string
}

export const VARIANTS: Record<
  Variant,
  {
    label: string
    create: readonly string[]
    leaf: readonly string[]
    queries: readonly [TriedQuery, TriedQuery]
  }
> = {
  partial: {
    label: 'Partial',
    create: ['CREATE INDEX ON orders', '  (created_at)', "  WHERE status = 'pending';"],
    leaf: ['12-01 09:14 → (18,3)', '12-02 11:40 → (977,1)', 'only pending orders have an entry'],
    queries: [
      {
        label: 'Pending orders',
        sql: ["WHERE status = 'pending'", 'ORDER BY created_at LIMIT 50'],
        plan: 'Index Scan',
        uses: true,
        why: 'The query repeats the condition of the index, so every row it wants has an entry.',
      },
      {
        label: 'Orders of any status',
        sql: ['ORDER BY created_at LIMIT 50'],
        plan: 'Seq Scan, then Sort',
        uses: false,
        why: 'Most orders have no entry in this index, so it cannot answer the query.',
      },
    ],
  },
  expression: {
    label: 'Expression',
    create: ['CREATE INDEX ON customers', '  (lower(email));'],
    leaf: [
      'an@example.com → (40,2)',
      'binh@example.com → (7,5)',
      'holds the result of lower(email)',
    ],
    queries: [
      {
        label: 'The same expression',
        sql: ['WHERE lower(email)', "  = 'an@example.com'"],
        plan: 'Index Scan',
        uses: true,
        why: 'The query compares lower(email), and that is the value stored in the index.',
      },
      {
        label: 'The plain column',
        sql: ["WHERE email = 'An@example.com'"],
        plan: 'Seq Scan',
        uses: false,
        why: 'The query compares email itself. The index only knows the lower-case form.',
      },
    ],
  },
  covering: {
    label: 'Covering',
    create: ['CREATE INDEX ON orders', '  (customer_id) INCLUDE (total);'],
    leaf: [
      '42 → (3,1), total 129.90',
      '42 → (9,1), total 15.00',
      'total is stored, but not sorted',
    ],
    queries: [
      {
        label: 'Total of one customer',
        sql: ['SELECT total …', '  WHERE customer_id = 42'],
        plan: 'Index Only Scan',
        uses: true,
        why: 'Both columns are in the leaf. The heap is visited only for pages that are not all-visible.',
      },
      {
        label: 'Total and status',
        sql: ['SELECT total, status …', '  WHERE customer_id = 42'],
        plan: 'Index Scan',
        uses: false,
        why: 'status is not in the index, so each row needs its heap page. The index still finds the rows.',
      },
    ],
  },
}

// ---------- What a write costs ----------

export interface WriteState {
  qtyIndex: boolean
  heap: number
  entries: Record<IndexName, number>
  /** Indexes that got an entry in the last step. */
  touched: readonly IndexName[]
  hot: boolean
}
export type IndexName = 'product_id' | 'warehouse_id' | 'qty'
export type WriteEvent = { type: 'insert' } | { type: 'update' } | { type: 'index' }

export const writes: Machine<WriteState, WriteEvent> = {
  initial: {
    qtyIndex: false,
    heap: 0,
    entries: { product_id: 0, warehouse_id: 0, qty: 0 },
    touched: [],
    hot: false,
  },
  intro:
    'inventory has an index on product_id and one on warehouse_id. Write rows and count what each write costs. Then add an index on qty and update again.',
  step(s, e) {
    if (e.type === 'index')
      return {
        state: { ...s, qtyIndex: !s.qtyIndex, touched: [], hot: false },
        note: s.qtyIndex
          ? 'The index on qty is dropped. Updates of qty can be HOT again.'
          : 'An index on qty exists now. Every update of qty changes an indexed column.',
      }
    const all: IndexName[] = ['product_id', 'warehouse_id', ...(s.qtyIndex ? ['qty' as const] : [])]
    const hot = e.type === 'update' && !s.qtyIndex
    const touched = hot ? [] : all
    const entries = { ...s.entries }
    for (const name of touched) entries[name]++
    return {
      state: { ...s, heap: s.heap + 1, entries, touched, hot },
      note:
        e.type === 'insert'
          ? `INSERT writes 1 row version and ${all.length} index entries, one for each index.`
          : hot
            ? 'UPDATE of qty writes 1 row version and no index entry: a HOT update. No indexed column changed, and the page has room.'
            : `UPDATE of qty writes 1 row version and ${all.length} index entries. All indexes get one, because the new version has a new address.`,
    }
  },
  next: () => null,
}

// ---------- BRIN and GIN ----------

const PAGES_PER_RANGE = 128
export interface BlockRange {
  pages: string
  min: number
  max: number
}

/** Example min and max of the day, per block range: rows in time order, or in any order. */
export function brinRanges(inOrder: boolean): BlockRange[] {
  const days = inOrder
    ? [
        [1, 1],
        [1, 2],
        [2, 3],
        [4, 4],
        [5, 5],
        [5, 6],
      ]
    : [
        [1, 6],
        [1, 5],
        [2, 6],
        [1, 6],
        [1, 6],
        [2, 5],
      ]
  return days.map(([min = 1, max = 1], i) => ({
    pages: `${i * PAGES_PER_RANGE}–${(i + 1) * PAGES_PER_RANGE - 1}`,
    min,
    max,
  }))
}

export const mayHold = (r: BlockRange, day: number) => r.min <= day && day <= r.max

export const PRODUCTS = [
  { ctid: '(0,1)', attributes: '{"color": "red", "size": "M"}' },
  { ctid: '(0,2)', attributes: '{"color": "red", "volt": 230}' },
  { ctid: '(1,1)', attributes: '{"size": "M"}' },
] as const

/** GIN with jsonb_ops: one entry per key and per value, each with a list of rows. */
export const POSTINGS = {
  color: ['(0,1)', '(0,2)'],
  red: ['(0,1)', '(0,2)'],
  size: ['(0,1)', '(1,1)'],
  M: ['(0,1)', '(1,1)'],
  volt: ['(0,2)'],
  '230': ['(0,2)'],
} as const
export type GinEntry = keyof typeof POSTINGS

export const GIN_QUERIES = {
  red: { label: '@> {"color": "red"}', entries: ['color', 'red'] },
  redM: { label: '@> {"color": "red", "size": "M"}', entries: ['color', 'red', 'size', 'M'] },
} as const satisfies Record<string, { label: string; entries: readonly GinEntry[] }>
export type GinQuery = keyof typeof GIN_QUERIES

/** Rows that are in the list of every entry the query needs. */
export function ginRows(query: GinQuery): string[] {
  const lists = GIN_QUERIES[query].entries.map((e) => POSTINGS[e] as readonly string[])
  return PRODUCTS.map((p) => p.ctid).filter((ctid) => lists.every((l) => l.includes(ctid)))
}
