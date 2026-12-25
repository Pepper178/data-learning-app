// A join of orders to customers, one order at a time. Equality with NULL is never true, so a NULL
// key matches nothing (https://spark.apache.org/docs/latest/sql-ref-null-semantics.html). A
// broadcast changes how the join runs, never which rows it returns.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type JoinType = 'inner' | 'left' | 'cross'

export interface Person {
  key: string
  id: string | null
  country: string
}

export interface Order extends Person {
  order: string
}

export interface Pair {
  order: Order
  customer: Person | null
}

export interface JoinState {
  type: JoinType
  twoKeys: boolean
  broadcast: boolean
  orders: readonly Order[]
  customers: readonly Person[]
  /** How many orders have been matched. */
  done: number
}

export type JoinEvent =
  | { type: 'join'; how: JoinType }
  | { type: 'keys'; two: boolean }
  | { type: 'hint'; broadcast: boolean }
  | { type: 'match' }
  | { type: 'duplicate' }
  | { type: 'nulls' }

const order = (order: string, id: string | null, country: string): Order => ({
  key: order,
  order,
  id,
  country,
})
const customer = (key: string, id: string | null, country: string): Person => ({ key, id, country })

export const START: JoinState = {
  type: 'inner',
  twoKeys: false,
  broadcast: false,
  orders: [
    order('o1', 'c1', 'VN'),
    order('o2', 'c2', 'US'),
    order('o3', 'c2', 'DE'),
    order('o4', 'c9', 'VN'),
  ],
  customers: [customer('k1', 'c1', 'VN'), customer('k2', 'c2', 'US'), customer('k3', 'c3', 'JP')],
  done: 0,
}

export const SECOND_C2 = customer('k4', 'c2', 'DE')

export const show = (id: string | null) => id ?? 'NULL'

/** The customers that pair with this order. */
export function matches(s: JoinState, o: Order): Person[] {
  if (s.type === 'cross') return [...s.customers]
  return s.customers.filter(
    (c) => o.id !== null && c.id === o.id && (!s.twoKeys || c.country === o.country),
  )
}

/** The result rows one order adds. */
export function rowsFor(s: JoinState, o: Order): Pair[] {
  const hits = matches(s, o)
  if (hits.length === 0) return s.type === 'left' ? [{ order: o, customer: null }] : []
  return hits.map((c) => ({ order: o, customer: c }))
}

export const result = (s: JoinState, done = s.done): Pair[] =>
  s.orders.slice(0, done).flatMap((o) => rowsFor(s, o))

export const unmatched = (s: JoinState) =>
  s.orders.slice(0, s.done).filter((o) => matches(s, o).length === 0).length

const restart = (s: JoinState): JoinState => ({ ...s, done: 0 })

function step(s: JoinState, event: JoinEvent): Outcome<JoinState> | null {
  switch (event.type) {
    case 'join':
      if (event.how === s.type) return null
      return {
        state: restart({ ...s, type: event.how }),
        note: `Now ${event.how === 'inner' ? 'an' : 'a'} ${event.how} join. The matching starts over.`,
      }
    case 'keys':
      if (event.two === s.twoKeys) return null
      return {
        state: restart({ ...s, twoKeys: event.two }),
        note: `Rows now match on ${event.two ? 'customer_id and country' : 'customer_id'}. The matching starts over.`,
      }
    case 'hint':
      if (event.broadcast === s.broadcast) return null
      return {
        state: { ...s, broadcast: event.broadcast },
        note: event.broadcast
          ? 'customers is now copied to every executor. The result rows are the same.'
          : 'No hint: Spark chooses how to run the join. The result rows are the same.',
      }
    case 'match': {
      const o = s.orders[s.done]
      if (!o) return null
      const hits = matches(s, o)
      const added = rowsFor(s, o).length
      const why =
        s.type === 'cross'
          ? `pairs with all ${hits.length} customers`
          : o.id === null
            ? `has a NULL key. NULL equals nothing, not even NULL`
            : hits.length === 0
              ? 'finds no match'
              : hits.length === 1
                ? 'finds 1 match'
                : `finds ${hits.length} matches, so it appears ${hits.length} times`
      return {
        state: { ...s, done: s.done + 1 },
        note: `${o.order} ${why}: ${added === 0 ? 'no row' : `${added} ${added === 1 ? 'row' : 'rows'}`} added${s.type === 'left' && hits.length === 0 ? ', with NULL on the right' : ''}.`,
      }
    }
    case 'duplicate':
      if (s.customers.includes(SECOND_C2)) return null
      return {
        state: restart({ ...s, customers: [...s.customers, SECOND_C2] }),
        note: 'customers now holds c2 twice, once for US and once for DE. The matching starts over.',
      }
    case 'nulls':
      if (s.orders.some((o) => o.id === null)) return null
      return {
        state: restart({
          ...s,
          orders: [...s.orders, order('o5', null, 'VN')],
          customers: [...s.customers, customer('k5', null, 'VN')],
        }),
        note: 'An order and a customer arrive with a NULL customer_id. The matching starts over.',
      }
  }
}

export const JOIN: Machine<JoinState, JoinEvent> = {
  initial: START,
  intro: 'Spark looks for the customers of each order. This picture takes one order at a time.',
  step,
  next: (s) => (s.done < s.orders.length ? { type: 'match' } : null),
}

export const MACHINE = predictOnce(JOIN, {
  ask: (s) => {
    if (s.done >= s.orders.length) return null
    const n = result(s, s.orders.length).length
    const options = [...new Set([s.orders.length, n, n + 1])].sort((a, b) => a - b)
    if (options.length < 3) options.push(n + 2)
    return {
      text: `${s.orders.length} orders, ${s.customers.length} customers, ${s.type === 'inner' ? 'an' : 'a'} ${s.type} join${s.type === 'cross' ? '' : ` on ${s.twoKeys ? 'both keys' : 'customer_id'}`}. How many result rows?`,
      options: options.map(String),
      answer: String(n),
      why: 'Each order adds one row per match. With no match, only a left join keeps it.',
    }
  },
  decides: (e, s) => e.type === 'match' && s.done === s.orders.length - 1,
  place: 'result',
})

/** At most 34 columns a line. */
export function code(s: JoinState): string[] {
  const right = s.broadcast ? 'F.broadcast(customers)' : 'customers'
  if (s.type === 'cross') return ['orders.crossJoin(', `    ${right})`]
  const on = s.twoKeys
    ? ['    on=["customer_id",', '        "country"],']
    : ['    on="customer_id",']
  return ['orders.join(', `    ${right},`, ...on, `    how="${s.type}")`]
}

export function plan(s: JoinState): string {
  if (s.broadcast) return 'customers is copied to each executor, so orders is not shuffled'
  return s.type === 'cross'
    ? 'every order row meets every customer row'
    : 'both sides are shuffled by key, unless Spark finds one side small enough to broadcast'
}
