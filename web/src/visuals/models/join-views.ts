// Worked examples of the joins lesson; rows are examples. union matches by position, unionByName
// by name: https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.unionByName.html

export type Join = 'inner' | 'left'

export const ORDERS = [
  { id: 'o6', coupon: 'TET' },
  { id: 'o7', coupon: 'OLD' },
  { id: 'o8', coupon: 'NEW' },
] as const

const COUPONS: Record<string, string> = { TET: '10%', NEW: '5%' }

export function couponJoin(how: Join): string[][] {
  return ORDERS.flatMap((o) => {
    const off = COUPONS[o.coupon]
    if (off === undefined && how === 'inner') return []
    return [[o.id, o.coupon, off ?? 'NULL']]
  })
}

export type Union = 'union' | 'unionByName'

const JAN = { columns: ['id', 'qty', 'price'], row: [1, 2, 50] }
const FEB = { columns: ['id', 'price', 'qty'], row: [2, 30, 4] }

/** The two rows under jan's column names. */
export function unionRows(method: Union): string[][] {
  const feb =
    method === 'union'
      ? FEB.row
      : JAN.columns.map((name) => FEB.row[FEB.columns.indexOf(name)] as number)
  return [JAN.row, feb].map((row) => row.map(String))
}

export type How = 'shuffle' | 'broadcast'

export const PARTS = [
  ['o1 VN', 'o2 US'],
  ['o3 US', 'o4 VN'],
] as const

/** What each executor holds when it joins. */
export function onExecutors(how: How) {
  const rows = PARTS.flat()
  return PARTS.map((part, i) => {
    const country = ['VN', 'US'][i] as string
    return how === 'broadcast'
      ? { orders: [...part], countries: ['VN', 'US'] }
      : { orders: rows.filter((r) => r.endsWith(country)), countries: [country] }
  })
}
