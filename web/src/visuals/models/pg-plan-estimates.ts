// From statistics to a row estimate, to costs, to the plan, to what really happens, as in
// PostgreSQL 17. Checked against https://www.postgresql.org/docs/17/row-estimation-examples.html,
// .../planner-stats.html, .../routine-vacuuming.html#AUTOVACUUM, and in the source
// (REL_17_STABLE) selfuncs.c (var_eq_const), analyze.c and autovacuum.c. Costs: pg-planner-cost.ts.
//
// Simplified on purpose:
// - Only the join is costed. Both plans read the refunded orders the same way.
// - ANALYZE's random sample always finds the same number of refunded rows.
// - Join times are examples: 1 ms per random page read (a network disk), 100 MB/s in order.
import type { Machine } from '../kit/sim'

import { cheapest, CUSTOMERS, hashJoinCost, nestedLoopCost, ORDERS } from './pg-planner-cost'

export type Join = 'Nested Loop' | 'Hash Join'

const FEW = 2_000
const MANY = 2_000_000
const SAMPLE = 30_000
/** Default settings: 50 + 0.1 × rows changed since the last ANALYZE. */
export const ANALYZE_THRESHOLD = 50 + 0.1 * ORDERS.rows

export interface Query {
  phase: 'estimated' | 'planned' | 'done'
  estimate: number
  costs: Record<Join, number>
  join: Join
}

export interface Run {
  estimate: number
  actual: number
  join: Join
  seconds: number
}

export interface PlanState {
  /** Orders with status refunded in the table now. */
  refunded: number
  /** Refunded rows among the 30,000 that the last ANALYZE sampled. */
  sampled: number
  /** Rows changed since the last ANALYZE. */
  modified: number
  fixed: boolean
  checked: boolean
  query: Query | null
  runs: readonly Run[]
  question: { answer: Join; why: string; prediction?: string | null; revealed: boolean } | null
}

export type PlanEvent =
  /** The next phase of the query: estimate, compare costs, execute. */
  | { type: 'query' }
  | { type: 'fix' }
  | { type: 'undo' }
  | { type: 'analyze' }
  | { type: 'autovacuum' }
  | { type: 'predict'; value: string | null }

export const JOINS: readonly Join[] = ['Nested Loop', 'Hash Join']
export const num = (n: number) => Math.round(n).toLocaleString('en-US')

/** What pg_stats stores for status = 'refunded' in most_common_freqs. */
export const frequency = (s: PlanState) => s.sampled / SAMPLE
export const estimateRows = (s: PlanState) => Math.round(frequency(s) * ORDERS.rows)
export const stale = (s: PlanState) => s.modified > 0

export function joinSeconds(join: Join, rows: number): number {
  return join === 'Nested Loop'
    ? Math.min(rows, CUSTOMERS.pages) * 0.001 + rows * 0.0000075
    : 10 + rows * 0.0000005
}

export function seconds(n: number): string {
  return `${n < 10 ? Number(n.toFixed(1)) : Math.round(n)} s`
}

type Step = ReturnType<Machine<PlanState, PlanEvent>['step']>

function advance(s: PlanState): Step {
  const q = s.query
  if (!q || q.phase === 'done') {
    const estimate = estimateRows(s)
    const costs = {
      'Nested Loop': nestedLoopCost(estimate),
      'Hash Join': hashJoinCost(estimate),
    }
    const join = cheapest(costs)
    const wrong = Math.max(estimate, s.refunded) / Math.min(estimate, s.refunded) >= 10
    return {
      state: {
        ...s,
        query: { phase: 'estimated', estimate, costs, join },
        question:
          wrong && !s.question
            ? {
                answer: join,
                why: `The planner never counts the table. It costs both joins for ${num(estimate)} rows, and for that number ${join} is cheaper.`,
                revealed: false,
              }
            : s.question,
      },
      note: `The planner reads the frequency of 'refunded' from pg_stats: ${num(ORDERS.rows)} rows × ${percent(s)} = ${num(estimate)} rows. It does not look at the table.`,
    }
  }
  if (q.phase === 'estimated') {
    const other = q.join === 'Nested Loop' ? 'Hash Join' : 'Nested Loop'
    return {
      state: {
        ...s,
        query: { ...q, phase: 'planned' },
        // Not answered: ask again the next time the estimate is far off.
        question: s.question?.prediction === undefined ? null : { ...s.question, revealed: true },
      },
      note: `For ${num(q.estimate)} rows, ${q.join} costs ${num(q.costs[q.join])} and ${other} ${num(q.costs[other])}. The planner takes the cheaper one.`,
    }
  }
  const time = joinSeconds(q.join, s.refunded)
  const off = s.refunded / q.estimate
  return {
    state: {
      ...s,
      query: { ...q, phase: 'done' },
      runs: [...s.runs, { estimate: q.estimate, actual: s.refunded, join: q.join, seconds: time }],
    },
    note:
      `The executor finds ${num(s.refunded)} refunded orders. ` +
      (q.join === 'Nested Loop'
        ? `The nested loop looks up a customer for each one: ${num(s.refunded)} loops, ${seconds(time)}.`
        : `The hash join reads customers once from start to end: ${seconds(time)}.`) +
      (off >= 10 || off <= 0.1
        ? ' The plan was right for the estimate, and wrong for the real rows.'
        : ''),
  }
}

export const percent = (s: PlanState) => `${Number((frequency(s) * 100).toFixed(2))} %`

function analyze(s: PlanState, lead: string): Step {
  if (s.modified === 0) return null
  const state = { ...s, sampled: s.refunded === MANY ? 2_925 : 3, modified: 0, query: null }
  return {
    state,
    note: `${lead} ANALYZE samples ${num(SAMPLE)} random rows and finds ${num(state.sampled)} refunded, so pg_stats now says ${percent(state)}.`,
  }
}

function change(s: PlanState, refunded: number): Step {
  if (s.refunded === refunded) return null
  const rows = MANY - FEW
  return {
    state: {
      ...s,
      refunded,
      modified: s.modified + rows,
      fixed: true,
      checked: false,
      query: null,
    },
    note:
      (refunded === MANY
        ? `A bulk fix marks ${num(rows)} more orders as refunded. `
        : `The fix is undone: ${num(rows)} orders are paid again. `) +
      'pg_stats does not change: it still describes the table as the last ANALYZE saw it.',
  }
}

export const machine: Machine<PlanState, PlanEvent> = {
  initial: {
    refunded: FEW,
    sampled: 3,
    modified: 0,
    fixed: false,
    checked: false,
    query: null,
    runs: [],
    question: null,
  },
  intro:
    'The query joins refunded orders to their customers. Only 2,000 of 20 million orders are refunded, and the statistics are fresh. Press Forward, or change the data yourself.',

  step(s, e) {
    // The data does not change in the middle of a query here.
    const busy = s.query !== null && s.query.phase !== 'done'
    switch (e.type) {
      case 'query':
        return advance(s)
      case 'fix':
        return busy ? null : change(s, MANY)
      case 'undo':
        return busy ? null : change(s, FEW)
      case 'analyze':
        return busy ? null : analyze(s, 'You run ANALYZE.')
      case 'autovacuum':
        if (busy) return null
        if (s.modified > ANALYZE_THRESHOLD)
          return analyze(s, `${num(s.modified)} rows changed, over the threshold.`)
        return {
          state: { ...s, checked: true },
          note: `Autovacuum compares: ${num(s.modified)} rows changed, and it starts ANALYZE above 50 + 0.1 × rows = ${num(ANALYZE_THRESHOLD)}. It does nothing.`,
        }
      case 'predict':
        if (!s.question || s.question.prediction !== undefined || s.question.revealed) return null
        return {
          state: { ...s, question: { ...s.question, prediction: e.value } },
          note: 'Now let the planner compare the costs.',
        }
    }
  },

  next(s) {
    if (s.query && s.query.phase !== 'done') {
      const asking =
        s.query.phase === 'estimated' && s.question !== null && s.question.prediction === undefined
      return asking ? null : { type: 'query' }
    }
    const last = s.runs.at(-1)
    if (last?.actual !== s.refunded || last.estimate !== estimateRows(s)) return { type: 'query' }
    if (!s.fixed) return { type: 'fix' }
    if (!stale(s)) return null
    return { type: s.checked ? 'analyze' : 'autovacuum' }
  },
}

export const CODE = [
  'SELECT c.country, count(*)',
  'FROM orders o JOIN customers c',
  '  ON c.id = o.customer_id',
  "WHERE o.status = 'refunded'",
  'GROUP BY c.country;',
  '-- the bulk fix, in one UPDATE',
  "UPDATE orders SET status = '…'",
  '  WHERE …;',
  'ANALYZE orders;',
] as const

export function currentLines(e: PlanEvent | null): number[] {
  switch (e?.type) {
    case 'query':
    case 'predict':
      return [0, 1, 2, 3, 4]
    case 'fix':
    case 'undo':
      return [6, 7]
    case 'analyze':
      return [8]
    default:
      return []
  }
}
