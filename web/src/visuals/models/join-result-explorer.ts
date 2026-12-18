// What each join returns, on four orders and three customers. Inner keeps matches, left keeps
// every order (NULLs where nothing matches), cross pairs every row with every row. Matching on
// two keys only pairs rows that agree on both. A broadcast hint changes how Spark runs the join
// (the small side is copied to every executor, so the big side is not shuffled), never the rows.
export type JoinType = 'inner' | 'left' | 'cross'

export interface Settings {
  type: JoinType
  twoKeys: boolean
  broadcast: boolean
}

export interface OutRow {
  order: string
  customer: string | null
}

export interface Outcome {
  rows: OutRow[]
  unmatched: number
  plan: string
}

const ORDERS = [
  { id: 'o1', customer: 'c1', country: 'VN' },
  { id: 'o2', customer: 'c2', country: 'US' },
  { id: 'o3', customer: 'c2', country: 'DE' },
  { id: 'o4', customer: 'c9', country: 'VN' },
]
const CUSTOMERS = [
  { id: 'c1', country: 'VN' },
  { id: 'c2', country: 'US' },
  { id: 'c3', country: 'JP' },
]

export const ORDERS_TEXT = 'orders: o1 (c1, VN), o2 (c2, US), o3 (c2, DE), o4 (c9, VN)'
export const CUSTOMERS_TEXT = 'customers: c1 (VN), c2 (US), c3 (JP)'

export function code(s: Settings): string[] {
  const right = s.broadcast ? 'F.broadcast(customers)' : 'customers'
  if (s.type === 'cross') return ['orders.crossJoin(', `    ${right})`]
  const on = s.twoKeys
    ? ['    on=["customer_id",', '        "country"],']
    : ['    on="customer_id",']
  return ['orders.join(', `    ${right},`, ...on, `    how="${s.type}")`]
}

export function outcome(s: Settings): Outcome {
  const plan = s.broadcast
    ? 'broadcast hash join: customers copied to each executor, orders not shuffled'
    : s.type === 'cross'
      ? 'nested loop over every pair'
      : 'sort-merge join (both sides shuffled), unless the small side is under the broadcast threshold'
  if (s.type === 'cross') {
    const rows = ORDERS.flatMap((o) => CUSTOMERS.map((c) => ({ order: o.id, customer: c.id })))
    return { rows, unmatched: 0, plan }
  }
  const rows: OutRow[] = []
  let unmatched = 0
  for (const o of ORDERS) {
    const hits = CUSTOMERS.filter(
      (c) => c.id === o.customer && (!s.twoKeys || c.country === o.country),
    )
    if (hits.length === 0) {
      unmatched++
      if (s.type === 'left') rows.push({ order: o.id, customer: null })
    }
    for (const c of hits) rows.push({ order: o.id, customer: c.id })
  }
  return { rows, unmatched, plan }
}
