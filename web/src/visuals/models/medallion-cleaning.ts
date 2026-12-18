// Bronze to silver, step by step. Simplified from the Databricks docs on ANSI mode and
// try_cast: with ANSI mode on (the default on serverless), CAST fails on a value such as 'n/a',
// while try_cast returns NULL. Rows with no amount are then dropped or kept, as you choose.
export type NullPolicy = 'drop' | 'keep'

export interface Row {
  id: string
  amount: string
  country: string | null
  day: string
}

export interface Step {
  why: string
  rows: Row[]
}

export interface Outcome {
  silverRows: number
  dropped: number
  nullAmounts: number
}

const BRONZE: Row[] = [
  { id: 'o1', amount: '12.50', country: 'VN', day: '2026-12-01' },
  { id: 'o2', amount: 'n/a', country: 'US', day: '2026-12-01' },
  { id: 'o3', amount: '7', country: null, day: '2026-12-02' },
  { id: 'o4', amount: '30.00', country: 'DE', day: '2026-12-02' },
  { id: 'o5', amount: '', country: 'VN', day: '2026-12-03' },
]

const isNumber = (v: string) => v !== '' && !Number.isNaN(Number(v))

export function code(policy: NullPolicy): string[] {
  return [
    'CREATE OR REPLACE TABLE',
    '  main.silver.orders AS',
    'SELECT * FROM (SELECT order_id,',
    '  try_cast(amount',
    '    AS DECIMAL(12,2)) AS amount,',
    "  coalesce(country, 'unknown')",
    '    AS country,',
    '  to_date(order_day) AS order_day',
    '  FROM main.bronze.orders)',
    policy === 'drop' ? 'WHERE amount IS NOT NULL;' : '-- no filter: NULL amounts stay;',
  ]
}

/** Which code line each step is about. */
export const STEP_LINES = [8, 3, 5, 7, 9]

export function steps(policy: NullPolicy): Step[] {
  const cast = BRONZE.map((r) => ({
    ...r,
    amount: isNumber(r.amount) ? Number(r.amount).toFixed(2) : 'NULL',
  }))
  const filled = cast.map((r) => ({ ...r, country: r.country ?? 'unknown' }))
  const final = policy === 'drop' ? filled.filter((r) => r.amount !== 'NULL') : filled
  return [
    {
      why: 'Bronze has 5 orders as strings: one amount is n/a, one is empty, one country is missing',
      rows: BRONZE,
    },
    {
      why: 'try_cast turns n/a and the empty amount into NULL. A plain CAST would fail the query with ANSI mode on',
      rows: cast,
    },
    { why: "coalesce fills the missing country with 'unknown'", rows: filled },
    { why: 'to_date turns the day strings into DATE values', rows: filled },
    {
      why:
        policy === 'drop'
          ? 'The WHERE drops the 2 rows with no amount; silver gets 3 clean rows'
          : 'All 5 rows go to silver; 2 have a NULL amount that sums and averages skip',
      rows: final,
    },
  ]
}

export function outcome(policy: NullPolicy): Outcome {
  const last = steps(policy).at(-1)?.rows ?? []
  return {
    silverRows: last.length,
    dropped: BRONZE.length - last.length,
    nullAmounts: last.filter((r) => r.amount === 'NULL').length,
  }
}
