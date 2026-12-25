// The worked examples of the liquid clustering lesson. Values are examples.
// Predictive optimization: https://docs.databricks.com/aws/en/optimizations/predictive-optimization

export type Order = 'arrived' | 'grouped'

/** Three files of an orders table, as order_date days of March 2026. */
export const LAYOUT: Record<Order, readonly (readonly number[])[]> = {
  arrived: [
    [3, 9, 14],
    [2, 8, 15],
    [1, 7, 13],
  ],
  grouped: [
    [1, 2, 3],
    [7, 8, 9],
    [13, 14, 15],
  ],
}

export const DAYS = [2, 8, 14] as const

export function skipping(order: Order, day: number) {
  return LAYOUT[order].map((days, i) => {
    const min = Math.min(...days)
    const max = Math.max(...days)
    return { file: `file ${i + 1}`, min, max, read: min <= day && day <= max }
  })
}

export type Setting = 'INHERIT' | 'ENABLE' | 'DISABLE'

/** The nearest level that does not say INHERIT decides; the account is on by default. */
export function effective(schema: Setting, table: Setting): { on: boolean; from: string } {
  if (table !== 'INHERIT') return { on: table === 'ENABLE', from: 'the table' }
  if (schema !== 'INHERIT') return { on: schema === 'ENABLE', from: 'the schema' }
  return { on: true, from: 'the account default' }
}

export const alterLines = (schema: Setting, table: Setting): string[] => [
  'ALTER SCHEMA main.sales',
  `  ${schema} PREDICTIVE OPTIMIZATION;`,
  'ALTER TABLE main.sales.orders',
  `  ${table} PREDICTIVE OPTIMIZATION;`,
]
