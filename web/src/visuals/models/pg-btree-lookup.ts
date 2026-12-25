// A walk through a small B-tree and the heap pages behind it, as in PostgreSQL 17. Checked
// against https://www.postgresql.org/docs/17/btree.html, .../indexes-multicolumn.html,
// .../indexes-index-only-scans.html and the source, branch REL_17_STABLE: nbtsearch.c, selfuncs.c
// (genericcostestimate, btcostestimate) and costsize.c (cost_index, cost_bitmap_heap_scan).
//
// Simplified on purpose:
// - 24 orders. An index leaf holds 4 entries and a heap page 1 row, so every page visit shows.
// - Costs count pages only (seq_page_cost 1, random_page_cost 4), no CPU. Like the real planner
//   they leave out the root and internal pages, which are nearly always cached.
// - No skip scan, which PostgreSQL 18 adds for a missing leading column.
import type { Machine } from '../kit/sim'

import { cheapest } from './pg-planner-cost'

export type Order = 'customer-first' | 'date-first'
export type QueryId = 'point' | 'range' | 'customer' | 'day'
export type Scan = 'Index Scan' | 'Index Only Scan' | 'Bitmap Heap Scan' | 'Seq Scan'

export interface Entry {
  customer: number
  /** Day of December. */
  day: number
  /** Heap page of the row. */
  page: number
}

const DAYS = [1, 2, 3, 4]
/** Orders arrive by date, with the customers in no particular order. */
const ARRIVAL = [44, 41, 46, 42, 45, 43]
export const ENTRIES: readonly Entry[] = DAYS.flatMap((day, d) =>
  ARRIVAL.map((customer, c) => ({ customer, day, page: d * ARRIVAL.length + c })),
)
const LEAF_SIZE = 4
const FANOUT = 3

export const key = (e: Entry, order: Order) =>
  order === 'customer-first' ? `${e.customer}, 12-0${e.day}` : `12-0${e.day}, ${e.customer}`

export interface Leaf {
  id: number
  entries: readonly Entry[]
}

export function leaves(order: Order, entries: readonly Entry[] = ENTRIES): Leaf[] {
  const sorted = entries.toSorted((a, b) =>
    order === 'customer-first'
      ? a.customer - b.customer || a.day - b.day
      : a.day - b.day || a.customer - b.customer,
  )
  return Array.from({ length: Math.ceil(sorted.length / LEAF_SIZE) }, (_, i) => ({
    id: i + 1,
    entries: sorted.slice(i * LEAF_SIZE, (i + 1) * LEAF_SIZE),
  }))
}

interface Condition {
  customer?: number
  day?: number
  /** Until the end instead of one day. */
  from?: boolean
}
export const QUERIES: Record<QueryId, { label: string; where: readonly string[] } & Condition> = {
  point: {
    label: 'One customer, one day',
    where: ['WHERE customer_id = 42', "  AND created_at = '2026-12-03'"],
    customer: 42,
    day: 3,
  },
  range: {
    label: 'One customer, from a day',
    where: ['WHERE customer_id = 42', "  AND created_at >= '2026-12-03'"],
    customer: 42,
    day: 3,
    from: true,
  },
  customer: { label: 'One customer', where: ['WHERE customer_id = 42'], customer: 42 },
  day: { label: 'One day', where: ["WHERE created_at = '2026-12-03'"], day: 3 },
}

const customerFits = (e: Entry, q: Condition) =>
  q.customer === undefined || e.customer === q.customer
const dayFits = (e: Entry, q: Condition) =>
  q.day === undefined || (q.from ? e.day >= q.day : e.day === q.day)
export const matches = (e: Entry, q: Condition) => customerFits(e, q) && dayFits(e, q)

/** The part of the index the scan must read: only leading conditions can narrow it. */
export function inBounds(e: Entry, q: Condition, order: Order): boolean {
  if (order === 'customer-first') return q.customer === undefined || matches(e, q)
  if (q.day === undefined) return true
  return dayFits(e, q) && (q.from === true || customerFits(e, q))
}

export interface Visit {
  kind: 'root' | 'internal' | 'leaf' | 'heap' | 'all'
  id: number
  note: string
}

export interface Config {
  query: QueryId
  order: Order
  covering: boolean
}

const internalOf = (leaf: number) => Math.ceil(leaf / FANOUT)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function leavesRead({ query, order }: Config): Leaf[] {
  return leaves(order).filter((l) => l.entries.some((e) => inBounds(e, QUERIES[query], order)))
}

/** Matching rows, in index order. */
function found({ query, order }: Config): Entry[] {
  return leaves(order).flatMap((l) => l.entries.filter((e) => matches(e, QUERIES[query])))
}

/** Heap page whose all-visible bit an UPDATE clears: the order of customer 42 on 12-03. */
export const UPDATED = ENTRIES.find((e) => e.customer === 42 && e.day === 3)?.page ?? 0

/** Every page the scan reads, in order. */
export function visits(c: Config, scan: Scan, updated: boolean): Visit[] {
  if (scan === 'Seq Scan')
    return [
      {
        kind: 'all',
        id: 0,
        note: `Read all ${ENTRIES.length} heap pages in file order and test every row. ${plural(found(c).length, 'row')} fit. Next-door pages are cheap to read, and no index page is needed.`,
      },
    ]
  const read = leavesRead(c)
  const q = QUERIES[c.query]
  const start = read[0]
  if (!start) return []
  const bounded = !leaves(c.order).every((l) => l.entries.every((e) => inBounds(e, q, c.order)))
  const path: Visit[] = [
    {
      kind: 'root',
      id: 0,
      note: bounded
        ? `Read the root. Compare the searched key with its keys, and follow the pointer to internal page ${internalOf(start.id)}.`
        : 'The query says nothing about the first index column, so there is no key to search for. The scan starts at the very first leaf.',
    },
    {
      kind: 'internal',
      id: internalOf(start.id),
      note: `Read internal page ${internalOf(start.id)}. It points to leaf ${start.id}, the first leaf that can hold a match.`,
    },
    ...read.map((l, i): Visit => {
      const hits = l.entries.filter((e) => matches(e, q)).length
      const passed = l.entries.filter((e) => inBounds(e, q, c.order) && !matches(e, q)).length
      return {
        kind: 'leaf',
        id: l.id,
        note:
          (i === 0 ? `Read leaf ${l.id}: ` : `Follow the link to the next leaf, ${l.id}: `) +
          `${hits} ${hits === 1 ? 'match' : 'matches'}` +
          (passed > 0
            ? `, and ${passed} other ${passed === 1 ? 'entry' : 'entries'} read for nothing.`
            : '.') +
          (i === read.length - 1 && scan === 'Bitmap Heap Scan'
            ? ' Their heap pages go into a bitmap, sorted by page number.'
            : ''),
      }
    }),
  ]
  let rows = found(c)
  if (scan === 'Bitmap Heap Scan') rows = rows.toSorted((a, b) => a.page - b.page)
  if (scan === 'Index Only Scan') rows = rows.filter((e) => updated && e.page === UPDATED)
  return [
    ...path,
    ...rows.map((e): Visit => ({
      kind: 'heap',
      id: e.page,
      note:
        scan === 'Index Only Scan'
          ? `The visibility map does not mark heap page ${e.page} as all-visible, so the scan must visit it to check the row. EXPLAIN ANALYZE counts this under Heap Fetches.`
          : `Follow the ctid (${e.page},1) to heap page ${e.page}, check that the row is visible, and return it.`,
    })),
  ]
}

/** Estimated page cost per scan. The date column follows the file order, customer_id does not. */
export function costs(c: Config): Partial<Record<Scan, number>> {
  const T = ENTRIES.length
  const N = found(c).length
  const index = leavesRead(c).length * 4
  const heap = Math.min(T, Math.ceil((2 * T * N) / (2 * T + N)))
  const worst = heap * 4
  const best = 4 + (N - 1)
  // The planner takes 0.75 × the first column's correlation for a multicolumn index.
  const correlation = c.order === 'date-first' ? 0.75 : 0
  const perPage = heap >= 2 ? 4 - 3 * Math.sqrt(heap / T) : 4
  return {
    ...(c.covering
      ? { 'Index Only Scan': index }
      : { 'Index Scan': index + worst + correlation ** 2 * (best - worst) }),
    'Bitmap Heap Scan': index + heap * perPage,
    'Seq Scan': T,
  }
}

export const chosen = (c: Config) => cheapest(costs(c) as Record<Scan, number>)

export interface WalkState {
  phase: 'start' | 'estimated' | 'planned'
  scan: Scan | null
  /** Pages read so far. */
  done: number
  /** An UPDATE cleared the all-visible bit of one page. */
  updated: boolean
  prediction?: string | null
  /** Set when the learner forces a scan: then there is nothing to predict. */
  forced: boolean
}

export type WalkEvent =
  | { type: 'estimate' }
  | { type: 'plan' }
  | { type: 'visit' }
  | { type: 'force'; scan: Scan }
  | { type: 'update' }
  | { type: 'vacuum' }
  | { type: 'predict'; value: string | null }

export function walk(c: Config): Machine<WalkState, WalkEvent> {
  const N = found(c).length
  const left = (s: WalkState) => (s.scan ? visits(c, s.scan, s.updated).length - s.done : 0)
  return {
    initial: { phase: 'start', scan: null, done: 0, updated: false, forced: false },
    intro:
      'The index is a sorted tree of pages; each leaf entry points to a heap page. Press Forward to plan the query and follow it page by page.',
    step(s, e) {
      switch (e.type) {
        case 'estimate':
          if (s.phase !== 'start') return null
          return {
            state: { ...s, phase: 'estimated' },
            note: `The planner expects ${N} of ${ENTRIES.length} rows. Now it compares the ways to read them.`,
          }
        case 'predict':
          if (s.phase !== 'estimated' || s.prediction !== undefined) return null
          return { state: { ...s, prediction: e.value }, note: 'Now let the planner choose.' }
        case 'plan': {
          if (s.phase === 'planned') return null
          const scan = chosen(c)
          return {
            state: { ...s, phase: 'planned', scan, done: 0 },
            note: `The planner picks ${scan}: ${show(costs(c)[scan] ?? 0)} is the lowest page cost.`,
          }
        }
        case 'force':
          if (s.scan === e.scan && s.done === 0) return null
          return {
            state: { ...s, phase: 'planned', scan: e.scan, done: 0, forced: true },
            note: `Other scans are switched off for this session, so the planner must use ${e.scan}. Its page cost is ${show(costs(c)[e.scan] ?? 0)}.`,
          }
        case 'visit': {
          const visit = s.scan && visits(c, s.scan, s.updated)[s.done]
          if (!visit) return null
          const done = s.done + 1
          const last = left(s) === 1
          return {
            state: { ...s, done },
            note:
              visit.note +
              (last && s.scan === 'Index Only Scan' && visit.kind === 'leaf'
                ? ' The visibility map marks these heap pages as all-visible, so total comes from the index and no heap page is read.'
                : ''),
          }
        }
        case 'update':
        case 'vacuum': {
          const updated = e.type === 'update'
          // Not in the middle of a scan.
          if (!c.covering || s.updated === updated || (s.done > 0 && left(s) > 0)) return null
          return {
            state: { ...s, updated, done: 0 },
            note: updated
              ? `Someone updates the order on heap page ${UPDATED}. That clears the page's all-visible bit in the visibility map. Read again.`
              : `VACUUM finds only visible rows on heap page ${UPDATED} and sets its all-visible bit again. Read again.`,
          }
        }
      }
    },
    next(s) {
      if (s.phase === 'start') return { type: 'estimate' }
      if (s.phase === 'estimated') return s.prediction === undefined ? null : { type: 'plan' }
      return left(s) > 0 ? { type: 'visit' } : null
    },
  }
}

export const show = (cost: number) => String(Math.round(cost * 10) / 10)

/** Pages read so far, by kind. */
export function progress(c: Config, s: WalkState) {
  const read = s.scan ? visits(c, s.scan, s.updated).slice(0, s.done) : []
  const all = read.some((v) => v.kind === 'all')
  return {
    read,
    index: read.filter((v) => v.kind !== 'heap' && v.kind !== 'all').length,
    heap: all ? ENTRIES.length : read.filter((v) => v.kind === 'heap').length,
  }
}

export function code(c: Config): string[] {
  return [
    'CREATE INDEX ON orders',
    `  (${c.order === 'customer-first' ? 'customer_id, created_at' : 'created_at, customer_id'})${c.covering ? '' : ';'}`,
    ...(c.covering ? ['  INCLUDE (total);'] : []),
    'EXPLAIN (ANALYZE, BUFFERS)',
    'SELECT total FROM orders',
    ...QUERIES[c.query].where,
  ]
}
