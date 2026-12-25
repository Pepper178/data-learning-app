// Small views for the Learn steps of de9-airflow/05-taskflow-and-xcom.
// Checked 2026-12-25:
// - calling a task while the file is parsed gives an XComArg (run with Airflow 3.4.1):
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/taskflow.html
// - the search order for connections (secrets backend, environment, database):
//   https://airflow.apache.org/docs/apache-airflow/stable/security/secrets/secrets-backend/index.html
import type { Machine } from '../kit/sim'

/** Step 1: what the variable n is, while parsing and while running. */
export type CallState = 'file' | 'parsed' | 'counted' | 'checked'
export type CallEvent = 'parse' | 'count' | 'check'

export const CALL_CODE = [
  '@task',
  'def count_rows() -> int:',
  '    return 1250',
  '',
  '@task',
  'def check(n: int): ...',
  '',
  'n = count_rows()',
  'check(n)',
] as const

export const CALL_LINES: Record<CallState, number[]> = {
  file: [],
  parsed: [7, 8],
  counted: [2],
  checked: [5],
}

export const callMachine: Machine<CallState, CallEvent> = {
  initial: 'file',
  intro: 'n = count_rows() looks like a normal Python call. See what n is when the file is parsed.',
  step: (s, e) => {
    if (e === 'parse' && s === 'file')
      return {
        state: 'parsed',
        note: 'Parsing ran the last two lines, but no function body. n is a placeholder (an XComArg), and using it in check(n) makes the dependency.',
      }
    if (e === 'count' && s === 'parsed')
      return {
        state: 'counted',
        note: 'In a run, the body of count_rows executes and returns 1250.',
      }
    if (e === 'check' && s === 'counted')
      return {
        state: 'checked',
        note: 'Before check starts, Airflow replaces the placeholder. The function gets a real number: n = 1250.',
      }
    return null
  },
  next: () => null,
}

/** Step 2: payments of one day, about 60 bytes each once they are JSON. */
export const ROW_STEPS = [1_000, 10_000, 100_000, 1_000_000] as const
export const ROW_BYTES = 60
export const PAYMENTS_PATH = '"s3://lake/payments/2026-12-05/"'

/** Step 3: the first place that knows the connection wins. */
export const SOURCES = [
  { id: 'vault', name: 'Vault, the secrets backend', host: 'pg-prod' },
  { id: 'env', name: 'AIRFLOW_CONN_POSTGRES_ORDERS', host: 'pg-test' },
  { id: 'database', name: 'Metadata database', host: 'pg-old' },
] as const
export type Source = (typeof SOURCES)[number]['id']

export function lookup(defined: ReadonlySet<Source>) {
  const winner = SOURCES.findIndex((s) => defined.has(s.id))
  return SOURCES.map((s, i) => ({
    ...s,
    result:
      winner !== -1 && i > winner
        ? ('not asked' as const)
        : i === winner
          ? ('found' as const)
          : ('not here' as const),
  }))
}
