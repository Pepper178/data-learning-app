// Worked examples of the reshaping lesson; rows are examples. A comparison with NULL is NULL, and
// filter keeps only true: https://spark.apache.org/docs/latest/sql-ref-null-semantics.html

export const COLUMNS = ['order_id', 'amount', 'fx_rate', 'raw_json']

export function newColumns(add: boolean, drop: boolean): string[] {
  const added = add ? [...COLUMNS, 'amount_eur'] : COLUMNS
  return drop ? added.filter((c) => c !== 'raw_json') : added
}

export const NAME = 'Ana Maria Silva'
export const nameParts = NAME.split(' ')

export const ORDERS = [
  { id: 'o1', region: 'EU', amount: 250 },
  { id: 'o2', region: 'EU', amount: 40 },
  { id: 'o3', region: 'US', amount: 300 },
  { id: 'o4', region: 'US', amount: 15 },
] as const

export type Combine = '&' | '|'

export const filtered = (how: Combine) =>
  ORDERS.filter((o) => {
    const eu = o.region === 'EU'
    const big = o.amount > 100
    return how === '&' ? eu && big : eu || big
  })

export const TAGGED = [
  { id: 'o1', tags: 'gift,web' },
  { id: 'o2', tags: 'web' },
  { id: 'o3', tags: 'web,vip,gift' },
] as const

export const tagRows = () =>
  TAGGED.flatMap((o) => o.tags.split(',').map((tag) => ({ id: o.id, tag })))

export function perTag() {
  const rows = tagRows()
  return [...new Set(rows.map((r) => r.tag))].map((tag) => ({
    tag,
    count: rows.filter((r) => r.tag === tag).length,
  }))
}
