// Worked examples of the bronze to silver lesson; values are examples. With ANSI mode on, CAST
// fails on a string that is not a number and try_cast returns NULL:
// https://docs.databricks.com/aws/en/sql/language-manual/functions/try_cast

export const BRONZE = [
  { id: 'o1', amount: '12.50', city: 'hue ' },
  { id: 'o2', amount: '7.00', city: 'Da Nang' },
] as const

export const silverRows = (trim: boolean) =>
  BRONZE.map((r) => ({ ...r, amount: Number(r.amount), city: trim ? r.city.trim() : r.city }))

export const VALUES = ['18.75', '', '1,200', 'free'] as const

export function cast(value: string, safe: boolean): string {
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value).toFixed(2)
  return safe ? 'NULL' : 'error: the query fails'
}

export type NullRule = 'keep' | 'zero' | 'drop'

export const AMOUNTS: readonly (number | null)[] = [30, null, 60, 90]

export function totals(rule: NullRule) {
  const rows =
    rule === 'drop'
      ? AMOUNTS.filter((a) => a !== null)
      : rule === 'zero'
        ? AMOUNTS.map((a) => a ?? 0)
        : AMOUNTS
  const known = rows.filter((a): a is number => a !== null)
  const sum = known.reduce((x, y) => x + y, 0)
  return { rows: rows.length, counted: known.length, sum, avg: sum / known.length }
}

export const history = (writes: number) =>
  Array.from({ length: writes }, (_, i) => ({
    version: i,
    operation: 'CREATE OR REPLACE TABLE AS SELECT',
  })).reverse()
