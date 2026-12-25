// Small models for the Learn steps on query plans. Checked against
// https://www.postgresql.org/docs/18/using-explain.html, .../planner-stats.html,
// .../view-pg-stats.html, .../runtime-config-resource.html (work_mem, hash_mem_multiplier), and
// in the source (REL_17_STABLE) selfuncs.c (var_eq_const) and nodeHash.c (ExecChooseHashTableSize).
import type { Machine } from '../kit/sim'

// ---------- Reading EXPLAIN ANALYZE ----------

export type NodeId = 'join' | 'orders' | 'customers'

/** Example output, folded to fit. `time` is the second number: ms per loop, children included. */
export const NODES: Record<
  NodeId,
  {
    label: string
    lines: readonly number[]
    time: number
    loops: number
    children: readonly NodeId[]
  }
> = {
  join: {
    label: 'Nested Loop',
    lines: [0, 1, 2],
    time: 31_000,
    loops: 1,
    children: ['orders', 'customers'],
  },
  orders: { label: 'Bitmap Heap Scan', lines: [3, 4, 5, 6], time: 6_000, loops: 1, children: [] },
  customers: {
    label: 'Index Scan',
    lines: [7, 8, 9, 10],
    time: 0.011,
    loops: 2_000_000,
    children: [],
  },
}

export const EXPLAIN = [
  'Nested Loop (rows=2000)',
  ' (actual time=0.120..31000.000',
  '  rows=2000000.00 loops=1)',
  ' -> Bitmap Heap Scan on orders o',
  '    (rows=2000)',
  '    (actual time=0.100..6000.000',
  '     rows=2000000.00 loops=1)',
  ' -> Index Scan on customers c',
  '    (rows=1)',
  '    (actual time=0.010..0.011',
  '     rows=1.00 loops=2000000)',
] as const

export const totalMs = (id: NodeId) => NODES[id].time * NODES[id].loops
/** Time in the node itself, without its children. */
export const ownMs = (id: NodeId) =>
  totalMs(id) - NODES[id].children.reduce((sum, c) => sum + totalMs(c), 0)

// ---------- What the MCV list knows ----------

/** Example skew: merchant number r sells 1/r as much as merchant 1. */
const MERCHANTS = 5_000
export const ROWS = 20_000_000
const sumTo = (n: number) =>
  Array.from({ length: n }, (_, i) => 1 / (i + 1)).reduce((a, b) => a + b)
const ALL = sumTo(MERCHANTS)

export const TARGETS = [10, 100, 1000] as const

export function merchantRows(rank: number): number {
  return Math.round(ROWS / rank / ALL)
}

/** Ignores sampling noise. `listed` means the merchant is one of the most common values. */
export function merchantEstimate(rank: number, target: number): { rows: number; listed: boolean } {
  if (rank <= target) return { rows: merchantRows(rank), listed: true }
  const rest = 1 - sumTo(target) / ALL
  return { rows: Math.round((ROWS * rest) / (MERCHANTS - target)), listed: false }
}

// ---------- Tracing a wrong estimate ----------

export interface TraceState {
  at: number
  fresh: boolean
}
export type TraceEvent = { type: 'down' } | { type: 'analyze' }

const REAL = 2_000_000
/** Each node hands its rows to the one above it. */
export const TRACE = [
  { name: 'Nested Loop with customers', own: 'joins what the node below returns' },
  { name: 'Hash Join with orders', own: 'joins what the node below returns' },
  {
    name: "Seq Scan on payments, status = 'refunded'",
    own: 'reads the statistics of payments.status',
  },
] as const

export const traceRows = (s: TraceState) => ({
  estimate: s.fresh ? 1_950_000 : 2_000,
  actual: REAL,
})

export const trace: Machine<TraceState, TraceEvent> = {
  initial: { at: 0, fresh: false },
  intro: 'The top node is wrong by a factor of 1,000. Is that where the error starts? Go down.',
  step(s, e) {
    if (e.type === 'analyze') {
      if (s.fresh) return null
      return {
        state: { ...s, fresh: true },
        note: 'After ANALYZE the scan estimates 1,950,000 rows. The two joins above it take that number as input, so they are right as well.',
      }
    }
    const node = TRACE[s.at + 1]
    if (!node) return null
    const last = s.at + 1 === TRACE.length - 1
    return {
      state: { ...s, at: s.at + 1 },
      note: last
        ? `${node.name} is wrong too, and no node is below it. The error starts here: this estimate comes from pg_stats.`
        : `${node.name} is wrong by the same factor. It only ${node.own}, so go on down.`,
    }
  },
  next: () => null,
}

// ---------- Correlated columns ----------

export const CITY = { rows: 10_000_000, city: 0.03, country: 0.1 }

export interface GeoState {
  created: boolean
  built: boolean
  estimate: number | null
}
export type GeoEvent = { type: 'create' } | { type: 'analyze' } | { type: 'explain' }

export function geoEstimate(built: boolean): number {
  return Math.round(CITY.rows * CITY.city * (built ? 1 : CITY.country))
}

export const geo: Machine<GeoState, GeoEvent> = {
  initial: { created: false, built: false, estimate: null },
  intro:
    'All customers in Lyon are in France, so 300,000 rows match. Ask the planner for its estimate.',
  step(s, e) {
    switch (e.type) {
      case 'explain': {
        const estimate = geoEstimate(s.built)
        return {
          state: { ...s, estimate },
          note: s.built
            ? 'The planner finds the pair (Lyon, FR) in the extended statistics and uses its real share, 3 %.'
            : `The planner multiplies the two shares: 3 % × 10 % = 0.3 % of 10 million rows. ` +
              (s.created ? 'The statistics object exists, but it is still empty.' : ''),
        }
      }
      case 'create':
        if (s.created) return null
        return {
          state: { ...s, created: true, estimate: null },
          note: 'CREATE STATISTICS only stores what to collect. No row has been read yet.',
        }
      case 'analyze':
        return {
          state: { ...s, built: s.created, estimate: null },
          note: s.created
            ? 'ANALYZE samples the table and fills in the pairs of city and country.'
            : 'ANALYZE refreshes the statistics of each column alone. Nothing says that the two belong together.',
        }
    }
  },
  next: () => null,
}

// ---------- work_mem ----------

export const WORK_MEM_MB = [4, 64, 256, 1024, 2048] as const
/** Example inputs. In memory, a sort needs more room than its rows take on disk. */
const SORT_DISK_MB = 890
const SORT_MEMORY_MB = 1_250
const HASH_MB = 480
const HASH_MEM_MULTIPLIER = 2

export function sortNode(workMem: number): { spills: boolean; lines: string[] } {
  const spills = SORT_MEMORY_MB > workMem
  return {
    spills,
    lines: spills
      ? ['Sort Method: external merge', `  Disk: ${SORT_DISK_MB * 1024}kB`]
      : ['Sort Method: quicksort', `  Memory: ${SORT_MEMORY_MB * 1024}kB`],
  }
}

export function hashNode(workMem: number): { spills: boolean; lines: string[] } {
  const parts = HASH_MB / (workMem * HASH_MEM_MULTIPLIER)
  // The number of batches is a power of two.
  const batches = 2 ** Math.max(0, Math.ceil(Math.log2(parts)))
  return {
    spills: batches > 1,
    lines: [
      `Hash  Batches: ${batches}`,
      `  Memory Usage: ${Math.round((HASH_MB * 1024) / batches)}kB`,
    ],
  }
}
