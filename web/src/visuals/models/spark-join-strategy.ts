// Which join Spark picks for `orders` (2 TB) and a smaller table, and how each one brings
// matching rows together. Checked against Spark 4.3: the rules in
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/SparkStrategies.scala
// (JoinSelection), https://spark.apache.org/docs/latest/sql-performance-tuning.html (join
// hints, autoBroadcastJoinThreshold), maxBroadcastTableSize in SQLConf.scala, and plans
// printed by explain() on Spark 4.3.0 for every hint used here.
//
// Simplified on purpose:
// - Two of 50 executors, and two of 200 shuffle partitions, one on each.
// - The size of a hash table is taken as the size of the table; in memory it is often larger.
// - AQE could still switch a sort-merge join to a broadcast at run time; it is left out.
import type { Machine } from '../kit/sim'

import { formatMb } from './spark-cluster'
import { partitionOf } from './spark-hash'

export const EXECUTOR_COUNT = 50
export const SHUFFLE_PARTITIONS = 200
/** spark.sql.autoBroadcastJoinThreshold */
export const THRESHOLD_MB = 10
/** spark.sql.maxBroadcastTableSize: Spark refuses to broadcast more. */
export const BROADCAST_LIMIT_MB = 8 * 1_024
/** What an executor can give to one hash table in this example. */
export const EXECUTOR_MEMORY_MB = 4 * 1_024
export const ORDERS_MB = 2 * 1_024 * 1_024

export type Table = 'vip_customers' | 'active_customers' | 'customers'
export const TABLE_MB: Record<Table, number> = {
  vip_customers: 8,
  active_customers: 6 * 1_024,
  customers: 40 * 1_024,
}
export type Hint = 'none' | 'BROADCAST' | 'SHUFFLE_HASH'
export type Strategy = 'BroadcastHashJoin' | 'ShuffledHashJoin' | 'SortMergeJoin'

/** The first rule that fits: the hint, then the size, then sort-merge. */
export function pick(mb: number, hint: Hint): Strategy {
  if (hint === 'BROADCAST') return 'BroadcastHashJoin'
  if (hint === 'SHUFFLE_HASH') return 'ShuffledHashJoin'
  return mb <= THRESHOLD_MB ? 'BroadcastHashJoin' : 'SortMergeJoin'
}

/** Why a broadcast of this size does not work, or null when it does. */
export function broadcastFailure(mb: number): string | null {
  if (mb > BROADCAST_LIMIT_MB)
    return `The driver stops the job: Cannot broadcast the table that is larger than 8.0 GiB. The hint does not lift that limit.`
  if (mb > EXECUTOR_MEMORY_MB)
    return `Each executor must hold all ${formatMb(mb)} in memory and has ${formatMb(EXECUTOR_MEMORY_MB)}. A broadcast hash table cannot spill: OutOfMemoryError.`
  return null
}

export interface OrderRow {
  id: string
  key: number
}
/** The rows of `orders` each executor has read. */
export const ORDERS: readonly (readonly OrderRow[])[] = [
  [
    { id: 'o1', key: 12 },
    { id: 'o2', key: 1 },
    { id: 'o3', key: 5 },
  ],
  [
    { id: 'o4', key: 12 },
    { id: 'o5', key: 7 },
    { id: 'o6', key: 3 },
  ],
]
export const orderRows = ORDERS.flat()

export interface SmallRow {
  id: string
  key: number
}
/** The other table: customer 12 once, or twice when the key is not unique. */
export function smallRows(duplicate: boolean): SmallRow[] {
  return [
    { id: 'c12', key: 12 },
    { id: 'c1', key: 1 },
    { id: 'c7', key: 7 },
    { id: 'c4', key: 4 },
    ...(duplicate ? [{ id: 'c12 again', key: 12 }] : []),
  ]
}

export interface JoinConfig {
  table: Table
  hint: Hint
  duplicate: boolean
}

/** What an inner join returns: one row per matching pair, whatever the strategy. */
export function joined(c: JoinConfig): { id: string; order: OrderRow; small: SmallRow }[] {
  return orderRows.flatMap((order) =>
    smallRows(c.duplicate)
      .filter((small) => small.key === order.key)
      .map((small) => ({ id: `${order.id} + ${small.id}`, order, small })),
  )
}

export type Phase =
  'scan' | 'collected' | 'failed' | 'broadcast' | 'shuffled' | 'sorted' | 'built' | 'done'

export interface JoinState {
  phase: Phase
  prediction?: string | null
}
export type JoinEvent = { type: 'go' } | { type: 'predict'; value: string | null }

const NEXT: Record<Strategy, Partial<Record<Phase, Phase>>> = {
  BroadcastHashJoin: { scan: 'collected', collected: 'broadcast', broadcast: 'done' },
  SortMergeJoin: { scan: 'shuffled', shuffled: 'sorted', sorted: 'done' },
  ShuffledHashJoin: { scan: 'shuffled', shuffled: 'built', built: 'done' },
}

export function following(c: JoinConfig, phase: Phase): Phase | null {
  const strategy = pick(TABLE_MB[c.table], c.hint)
  const next = NEXT[strategy][phase] ?? null
  if (strategy !== 'BroadcastHashJoin') return next
  const mb = TABLE_MB[c.table]
  // The size limit is checked while the driver collects; the memory only when copies arrive.
  if (phase === 'scan' && mb > BROADCAST_LIMIT_MB) return 'failed'
  if (phase === 'collected' && broadcastFailure(mb)) return 'failed'
  return next
}

/** On which of the two executors a row is, by its shuffle partition. */
export const placeOf = (key: number) => partitionOf(key, 2)

function noteFor(c: JoinConfig, phase: Phase): string {
  const mb = TABLE_MB[c.table]
  const share = formatMb(mb / SHUFFLE_PARTITIONS)
  switch (phase) {
    case 'scan':
      return ''
    case 'collected':
      return `The driver collects all of ${c.table}, ${formatMb(mb)}, into its own memory. No row of orders has moved.`
    case 'failed':
      return broadcastFailure(mb) ?? ''
    case 'broadcast':
      return `Every executor gets a full copy of ${c.table} as a hash table. orders stays where it was read.`
    case 'shuffled':
      return `Both tables are shuffled: hash(customer_id) mod ${SHUFFLE_PARTITIONS} sends equal keys to the same task. All 2 TB of orders cross the network.`
    case 'sorted':
      return 'Each task sorts its rows of both tables by key. What does not fit in memory spills to disk, so size is no problem.'
    case 'built':
      return `Each task builds a hash table from its share of ${c.table}, about ${share}. No sort is needed, but the share has to fit in memory.`
    case 'done': {
      const out = joined(c).length
      const how =
        pick(mb, c.hint) === 'SortMergeJoin'
          ? 'Each task walks both sorted lists once, side by side.'
          : 'Each order looks up its key in the hash table.'
      return `${how} ${out} rows come out: one per matching pair${c.duplicate ? ', so every order of c12 appears twice' : ''}.`
    }
  }
}

export function joinMachine(c: JoinConfig, ask = true): Machine<JoinState, JoinEvent> {
  const strategy = pick(TABLE_MB[c.table], c.hint)
  const asks = (s: JoinState) => ask && following(c, s.phase) === 'done'
  return {
    initial: { phase: 'scan' },
    intro: `Each executor has read some orders. ${c.table} is ${formatMb(TABLE_MB[c.table])}, and the plan says ${strategy}. Press Forward and watch which rows move.`,
    step(s, e) {
      if (e.type === 'predict')
        return asks(s) && s.prediction === undefined
          ? {
              state: { ...s, prediction: e.value },
              note: 'Step forward: the tasks now match the rows.',
            }
          : null
      const phase = following(c, s.phase)
      return phase ? { state: { ...s, phase }, note: noteFor(c, phase) } : null
    },
    next: (s) =>
      following(c, s.phase) === null || (asks(s) && s.prediction === undefined)
        ? null
        : { type: 'go' },
  }
}

export const asksNow = (c: JoinConfig, s: JoinState) =>
  s.prediction !== undefined || following(c, s.phase) === 'done'

const rows = (n: number) => `${n} rows`

export function prediction(c: JoinConfig) {
  const out = joined(c).length
  const pairs = orderRows.length * smallRows(c.duplicate).length
  return {
    question: `6 orders meet ${smallRows(c.duplicate).length} customer rows. How many rows does the inner join return?`,
    options: [...new Set([4, 6, pairs])].map(rows),
    answer: rows(out),
    why: c.duplicate
      ? 'o1 and o4 each match two rows of c12. The strategy never changes the result; duplicate keys do. Count rows per key before you join.'
      : 'Four orders find their customer; o3 and o6 match nothing. The strategy never changes this result, only what it costs.',
  }
}

export interface Cost {
  shuffledMb: number
  broadcastMb: number
  /** What one hash table takes; 0 for a sort-merge join. */
  tableMb: number
}

export function cost(c: JoinConfig): Cost {
  const mb = TABLE_MB[c.table]
  const strategy = pick(mb, c.hint)
  if (strategy === 'BroadcastHashJoin')
    return mb > BROADCAST_LIMIT_MB
      ? { shuffledMb: 0, broadcastMb: 0, tableMb: mb }
      : { shuffledMb: 0, broadcastMb: mb * EXECUTOR_COUNT, tableMb: mb }
  return {
    shuffledMb: ORDERS_MB + mb,
    broadcastMb: 0,
    tableMb: strategy === 'ShuffledHashJoin' ? mb / SHUFFLE_PARTITIONS : 0,
  }
}

export function formatBytes(mb: number): string {
  return mb >= 1_024 * 1_024 ? `${(mb / 1_024 / 1_024).toFixed(1)} TB` : formatMb(mb)
}

export function code(c: JoinConfig): { lines: string[]; current: number } {
  const strategy = pick(TABLE_MB[c.table], c.hint)
  const plan: Record<Strategy, string[]> = {
    BroadcastHashJoin: [
      'BroadcastHashJoin',
      ':- Scan orders',
      '+- BroadcastExchange',
      `   +- Scan ${c.table}`,
    ],
    SortMergeJoin: [
      'SortMergeJoin',
      ':- Sort',
      ':  +- Exchange hashpartitioning',
      ':     +- Scan orders',
      '+- Sort',
      '   +- Exchange hashpartitioning',
      `      +- Scan ${c.table}`,
    ],
    ShuffledHashJoin: [
      'ShuffledHashJoin',
      ':- Exchange hashpartitioning',
      ':  +- Scan orders',
      '+- Exchange hashpartitioning',
      `   +- Scan ${c.table}`,
    ],
  }
  return {
    lines: [
      ...(c.hint === 'none' ? ['SELECT *'] : [`SELECT /*+ ${c.hint}(c) */ *`]),
      'FROM orders o',
      `JOIN ${c.table} c`,
      '  ON o.customer_id = c.customer_id',
      '',
      '-- EXPLAIN, shortened',
      ...plan[strategy],
    ],
    current: 6,
  }
}

// Learn step 2: the merge of two sorted lists.

export const SORTED_ORDERS = [1, 5, 7, 12, 12] as const
export const SORTED_CUSTOMERS = [1, 4, 7, 12] as const
export interface MergeState {
  order: number
  customer: number
  /** Positions in the order list that found a match. */
  matched: readonly number[]
  compared: number
}

export const mergeMachine: Machine<MergeState, 'compare'> = {
  initial: { order: 0, customer: 0, matched: [], compared: 0 },
  intro:
    'One task has both sides sorted by customer_id, and a pointer at the top of each. Compare the two keys, again and again.',
  step(s) {
    const o = SORTED_ORDERS[s.order]
    const c = SORTED_CUSTOMERS[s.customer]
    if (o === undefined || c === undefined) return null
    const compared = s.compared + 1
    if (o === c)
      return {
        state: { ...s, order: s.order + 1, matched: [...s.matched, s.order], compared },
        note: `c${o} = c${c}: a match, one row comes out. The orders pointer moves on; the next order may have the same key.`,
      }
    return o < c
      ? {
          state: { ...s, order: s.order + 1, compared },
          note: `c${o} is smaller than c${c}. Everything below is sorted, so c${o} has no match: skip the order.`,
        }
      : {
          state: { ...s, customer: s.customer + 1, compared },
          note: `c${c} is smaller than c${o}: no later order can need it. Move the customers pointer.`,
        }
  },
  next: () => null,
}

// Learn step 3: pairs compared with and without an equality key.

/** Hours of the day. */
export const CLICKS = [9, 11, 14, 20] as const
export const CAMPAIGNS = [
  { id: 'k1', start: 8, end: 12 },
  { id: 'k2', start: 10, end: 15 },
  { id: 'k3', start: 18, end: 22 },
] as const
export type Campaign = (typeof CAMPAIGNS)[number]
export const inCampaign = (ts: number, c: Campaign) => ts >= c.start && ts <= c.end
export const loopMatches = (ts: number) => CAMPAIGNS.filter((c) => inCampaign(ts, c)).length

// Learn step 4: a hint while the table grows.

export const GROWTH = [
  { year: 2023, mb: 80 },
  { year: 2024, mb: 700 },
  { year: 2025, mb: 5 * 1_024 },
  { year: 2026, mb: 9 * 1_024 },
] as const

// Learn step 5: copies of one key on both sides.

export interface CopiesState {
  orders: number
  payments: number
}
export type CopiesEvent = 'order' | 'payment'
const MOST = 4

export const copiesMachine: Machine<CopiesState, CopiesEvent> = {
  initial: { orders: 1, payments: 1 },
  intro:
    'You meant order_id but joined on customer_id. Customer c12 has one order and one payment so far. Add more and count the result.',
  step(s, e) {
    const state = {
      orders: s.orders + (e === 'order' ? 1 : 0),
      payments: s.payments + (e === 'payment' ? 1 : 0),
    }
    if (Math.max(state.orders, state.payments) > MOST) return null
    const n = state.orders * state.payments
    return {
      state,
      note: `${state.orders} × ${state.payments} = ${n} rows for one customer. Every order is paired with every payment of c12, also with those of other orders.`,
    }
  },
  next: () => null,
}
