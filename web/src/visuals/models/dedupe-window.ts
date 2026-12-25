// Deduplication of four order events, step by step. distinct() drops rows equal in every column;
// dropDuplicates(["order_id"]) keeps one row per key with no promise which one; a row_number()
// window partitions by key, sorts, numbers and keeps 1. Rows equal in every ORDER BY column have no
// fixed order: https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-orderby
// Which tied or "any" row this model picks comes from the arrival order, which changes per run.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Method = 'window' | 'dropDuplicates' | 'distinct'
export type Stage = 'start' | 'partitioned' | 'sorted' | 'numbered' | 'done'

export interface Row {
  id: string
  order: string
  at: string
  status: string
  /** Position in the source log: a column that never ties between different rows. */
  seq: number
}

export interface DedupeState {
  method: Method
  stage: Stage
  rows: readonly Row[]
  tiebreaker: boolean
  /** Which run this is; a rerun meets tied rows in another order. */
  run: number
}

export type DedupeEvent =
  | { type: 'method'; method: Method }
  | { type: 'partition' }
  | { type: 'sort' }
  | { type: 'number' }
  | { type: 'filter' }
  | { type: 'apply' }
  | { type: 'tie' }
  | { type: 'rerun' }
  | { type: 'tiebreak' }

export const EVENTS: readonly Row[] = [
  { id: 'a', order: 'o1', at: '09:00', status: 'new', seq: 1 },
  { id: 'b', order: 'o1', at: '09:05', status: 'paid', seq: 2 },
  { id: 'c', order: 'o1', at: '09:05', status: 'paid', seq: 2 },
  { id: 'd', order: 'o2', at: '10:00', status: 'new', seq: 3 },
]

export const TIE: Row = { id: 'e', order: 'o1', at: '09:05', status: 'refunded', seq: 4 }

export const START: DedupeState = {
  method: 'window',
  stage: 'start',
  rows: EVENTS,
  tiebreaker: false,
  run: 1,
}

export const text = (r: Row) => `${r.order} ${r.at} ${r.status}`

/** The order the rows come in on this run. */
const arrival = (s: DedupeState) => (s.run % 2 === 1 ? s.rows : [...s.rows].reverse())

export const orders = (s: DedupeState) => [...new Set(s.rows.map((r) => r.order))].sort()

/** The rows of one order: in arrival order, or as the window sorts them. */
export function partition(s: DedupeState, order: string): Row[] {
  const rows = arrival(s).filter((r) => r.order === order)
  if (s.stage === 'start' || s.stage === 'partitioned') return rows
  return rows.sort((a, b) => b.at.localeCompare(a.at) || (s.tiebreaker ? b.seq - a.seq : 0))
}

/** The rows the chosen method keeps. */
export function kept(s: DedupeState): Row[] {
  if (s.method === 'distinct') {
    const seen = new Map(s.rows.map((r) => [`${text(r)} ${r.seq}`, r]))
    return [...seen.values()]
  }
  if (s.method === 'dropDuplicates')
    return orders(s).flatMap((o) => arrival(s).find((r) => r.order === o) ?? [])
  return orders(s).flatMap((o) => partition({ ...s, stage: 'done' }, o)[0] ?? [])
}

/** True when two different rows share the newest time of an order and nothing decides. */
export function undecided(s: DedupeState): boolean {
  if (s.tiebreaker) return false
  return orders(s).some((o) => {
    const [first, ...rest] = partition({ ...s, stage: 'done' }, o)
    return rest.some((r) => r.at === first?.at && r.status !== first.status)
  })
}

const summary = (s: DedupeState) => kept(s).map(text).join('; ')

const fresh = (s: DedupeState): DedupeState => ({ ...s, stage: 'start' })

function step(s: DedupeState, event: DedupeEvent): Outcome<DedupeState> | null {
  switch (event.type) {
    case 'method':
      if (event.method === s.method) return null
      return {
        state: fresh({ ...s, method: event.method }),
        note:
          event.method === 'window'
            ? 'The window method: partition, sort, number, then filter.'
            : `${event.method}: nothing has run yet.`,
      }
    case 'partition':
      if (s.method !== 'window' || s.stage !== 'start') return null
      return {
        state: { ...s, stage: 'partitioned' },
        note: 'partitionBy puts the rows of each order together. Inside a partition there is no order yet.',
      }
    case 'sort':
      if (s.stage !== 'partitioned') return null
      return {
        state: { ...s, stage: 'sorted' },
        note: `orderBy sorts each partition, newest first${s.tiebreaker ? ', then by seq' : ''}.`,
      }
    case 'number':
      if (s.stage !== 'sorted') return null
      return {
        state: { ...s, stage: 'numbered' },
        note: undecided(s)
          ? 'row_number counts 1, 2, 3 in each partition. Two different rows share the newest time, so which gets rn = 1 is not fixed.'
          : 'row_number counts 1, 2, 3 in each partition and starts again at the next order.',
      }
    case 'filter': {
      if (s.stage !== 'numbered') return null
      const state: DedupeState = { ...s, stage: 'done' }
      return { state, note: `rn = 1 keeps one row per order: ${summary(state)}.` }
    }
    case 'apply': {
      if (s.method === 'window' || s.stage === 'done') return null
      const state: DedupeState = { ...s, stage: 'done' }
      return {
        state,
        note:
          s.method === 'distinct'
            ? `distinct() drops only rows equal in every column, and keeps ${kept(state).length} rows. o1 still has more than one.`
            : `One row per order: ${summary(state)}. Spark does not promise which row of o1.`,
      }
    }
    case 'tie':
      if (s.rows.includes(TIE)) return null
      return {
        state: fresh({ ...s, rows: [...s.rows, TIE] }),
        note: 'A refund for o1 arrives with the same updated_at, 09:05, as the payment. The run starts over.',
      }
    case 'rerun':
      if (s.stage !== 'done') return null
      return {
        state: fresh({ ...s, run: s.run + 1 }),
        note: `Run ${s.run + 1}: the same rows, met in another order.`,
      }
    case 'tiebreak':
      if (s.method !== 'window' || s.tiebreaker) return null
      return {
        state: fresh({ ...s, tiebreaker: true }),
        note: 'orderBy now ends with seq, the position in the source log. It decides between equal times.',
      }
  }
}

function next(s: DedupeState): DedupeEvent | null {
  if (s.method !== 'window') return s.stage === 'done' ? null : { type: 'apply' }
  if (s.stage === 'start') return { type: 'partition' }
  if (s.stage === 'partitioned') return { type: 'sort' }
  if (s.stage === 'sorted') return { type: 'number' }
  return s.stage === 'numbered' ? { type: 'filter' } : null
}

export const DEDUPE: Machine<DedupeState, DedupeEvent> = {
  initial: START,
  intro: 'Order events as they arrived. One row is an exact copy, from a retried load.',
  step,
  next,
}

export const MACHINE = predictOnce(DEDUPE, {
  ask: (s) => {
    if (s.method !== 'window' || s.stage !== 'partitioned' || undecided(s)) return null
    const first = partition({ ...s, stage: 'done' }, 'o1')[0]
    if (!first) return null
    return {
      text: 'Each order is sorted newest first and numbered. Which o1 row gets rn = 1?',
      options: [...new Set(s.rows.filter((r) => r.order === 'o1').map(text))].sort(),
      answer: text(first),
      why: 'Rows are numbered from the newest updated_at, so the newest gets 1.',
    }
  },
  decides: (e) => e.type === 'number',
  place: 'result',
})

/** At most 34 columns a line. */
export function code(s: DedupeState): { lines: string[]; current: number[] } {
  if (s.method === 'distinct')
    return { lines: ['latest = events.distinct()'], current: s.stage === 'done' ? [0] : [] }
  if (s.method === 'dropDuplicates')
    return {
      lines: ['latest = events.dropDuplicates(', '    ["order_id"])'],
      current: s.stage === 'done' ? [0, 1] : [],
    }
  const lines = [
    'w = (Window',
    '  .partitionBy("order_id")',
    ...(s.tiebreaker
      ? ['  .orderBy(F.desc("updated_at"),', '           F.desc("seq")))']
      : ['  .orderBy(F.desc("updated_at")))']),
    'latest = (events.withColumn(',
    '    "rn", F.row_number().over(w))',
    '  .filter("rn = 1").drop("rn"))',
  ]
  const n = lines.length
  const current = {
    start: [],
    partitioned: [1],
    sorted: s.tiebreaker ? [2, 3] : [2],
    numbered: [n - 2],
    done: [n - 1],
  }[s.stage]
  return { lines, current }
}
