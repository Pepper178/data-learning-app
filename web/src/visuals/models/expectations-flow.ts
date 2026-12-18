// Pipeline expectations on six incoming rows, two of them bad. From the Databricks docs: with
// no ON VIOLATION clause an expectation only warns (bad rows are written, metrics recorded);
// DROP ROW removes bad rows before writing and records how many; FAIL UPDATE stops the update
// and rolls it back, so nothing is written.
export type Action = 'warn' | 'drop' | 'fail'

export interface InRow {
  id: string
  amount: number | null
  ok: boolean
}

export const ROWS: InRow[] = [
  { id: 'p1', amount: 20, ok: true },
  { id: 'p2', amount: -5, ok: false },
  { id: 'p3', amount: 13, ok: true },
  { id: 'p4', amount: null, ok: false },
  { id: 'p5', amount: 8, ok: true },
  { id: 'p6', amount: 41, ok: true },
]

export interface Outcome {
  written: number
  update: 'succeeded' | 'failed'
  metric: string
}

export function code(a: Action): string[] {
  const tail =
    a === 'warn'
      ? '  -- no ON VIOLATION: warn'
      : a === 'drop'
        ? '  ON VIOLATION DROP ROW'
        : '  ON VIOLATION FAIL UPDATE'
  return [
    'CREATE OR REFRESH STREAMING TABLE',
    '  silver_payments (',
    '  CONSTRAINT positive_amount',
    '  EXPECT (amount > 0)',
    tail,
    ') AS SELECT *',
    'FROM STREAM bronze_payments;',
  ]
}

export function outcome(a: Action): Outcome {
  const bad = ROWS.filter((r) => !r.ok).length
  if (a === 'warn')
    return { written: ROWS.length, update: 'succeeded', metric: `${bad} rows failed, kept` }
  if (a === 'drop')
    return { written: ROWS.length - bad, update: 'succeeded', metric: `${bad} rows dropped` }
  return { written: 0, update: 'failed', metric: 'none; the update stops' }
}

export function why(a: Action): string {
  if (a === 'warn')
    return 'No ON VIOLATION clause: p2 (−5) and p4 (NULL) fail the check but are written, and the failures are counted'
  if (a === 'drop')
    return 'DROP ROW: p2 and p4 are removed before writing; the count of dropped rows is recorded'
  return 'FAIL UPDATE: the first bad row stops the update, which rolls back, so the table is unchanged'
}
