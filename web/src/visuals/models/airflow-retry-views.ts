// Small views for the Learn steps of de9-airflow/03-idempotent-tasks.
// Checked 2026-12-25:
// - the wait before a retry, next_retry_datetime:
//   https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/models/taskinstance.py
// - execution_timeout: https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/tasks.html
// - INSERT … ON CONFLICT: https://www.postgresql.org/docs/current/sql-insert.html
// - os.replace is atomic on one file system: https://docs.python.org/3/library/os.html#os.replace
// Example values: the stock, the files, the outage and the run times.
import type { Machine } from '../kit/sim'

/** Step 1: the same two products written again and again. */
export type Stock = 'insert' | 'upsert'
export interface StockState {
  runs: number
}
export const STOCK = [
  { product: 7, qty: 40 },
  { product: 9, qty: 12 },
] as const
export const stockMachine = (way: Stock): Machine<StockState, 'run'> => ({
  initial: { runs: 0 },
  intro: 'The table inventory_daily is empty. Run the task for 5 December, then run it again.',
  step: ({ runs }) => {
    if (runs >= 3) return null
    const n = runs + 1
    return {
      state: { runs: n },
      note:
        n === 1
          ? 'The first run writes two rows. Both statements look right so far.'
          : way === 'insert'
            ? `Run ${n} adds the same two products again: ${n * 2} rows for 2 products.`
            : `Run ${n} finds a row for each key and writes the quantity into it. Still 2 rows.`,
    }
  },
  next: () => null,
})
export const STOCK_CODE: Record<Stock, readonly string[]> = {
  insert: ['INSERT INTO inventory_daily', '  SELECT … ;'],
  upsert: [
    'INSERT INTO inventory_daily',
    '  SELECT …',
    '  ON CONFLICT (day, product_id)',
    '  DO UPDATE',
    '  SET qty = excluded.qty;',
  ],
}

/** Step 2: a file written in place, or beside the old one and then swapped. */
export type FileWay = 'direct' | 'swap'
export interface FileState {
  /** Lines of the new file that are written; null when no new file was begun. */
  written: number | null
  alive: boolean
  done: boolean
}
export type FileEvent = 'half' | 'rest' | 'crash'
export const LINES = 500

export const fileMachine = (way: FileWay): Machine<FileState, FileEvent> => {
  const swap = way === 'swap'
  return {
    initial: { written: null, alive: true, done: false },
    intro:
      'stock.csv from yesterday is complete, and other jobs read it. Write the new one, and crash halfway.',
    step: (s, e) => {
      if (s.done) return null
      if (e === 'half')
        return s.written !== null && s.alive
          ? null
          : {
              state: { written: LINES / 2, alive: true, done: false },
              note: `${s.alive ? 'Half' : 'The retry starts again. Half'} of the new lines are written ${swap ? 'to a temporary file. Readers still get the old one.' : 'over the old file. Readers now get half a file.'}`,
            }
      if (s.written === null || !s.alive) return null
      if (e === 'crash')
        return {
          state: { ...s, alive: false },
          note: swap
            ? 'The task dies. Only the temporary file is incomplete, and nobody reads that one.'
            : 'The task dies. stock.csv stays cut in half, and readers cannot see that lines are missing.',
        }
      return {
        state: { written: LINES, alive: true, done: true },
        note: swap
          ? 'The new file is complete. os.replace swaps the name in one step: readers get the old file or the new one, never half.'
          : 'The file is complete again. Everybody who read it before this moment got half of it.',
      }
    },
    next: () => null,
  }
}

/** Step 3: when the tries of a task start, in minutes, during an outage of 25 minutes. */
export const OUTAGE = 25
export const RETRY_DELAY = 5
export function tries(retries: number, backoff: boolean): { at: number; ok: boolean }[] {
  const list: { at: number; ok: boolean }[] = []
  let at = 0
  for (let n = 1; n <= retries + 1; n++) {
    list.push({ at, ok: at >= OUTAGE })
    if (at >= OUTAGE) break
    // Airflow waits between this value and twice this value; the shortest wait is drawn.
    at += RETRY_DELAY * (backoff ? 2 ** (n - 1) : 1)
  }
  return list
}

/** Step 4: five nights of a task that usually takes 20 minutes; null hangs forever. */
export const NIGHTS = [
  { night: 'Mon', minutes: 18 },
  { night: 'Tue', minutes: 20 },
  { night: 'Wed, month end', minutes: 45 },
  { night: 'Thu', minutes: 21 },
  { night: 'Fri, waits for a lock', minutes: null },
] as const
export const TIMEOUTS = [30, 60, 120, 180] as const

export function timeoutNote(limit: number): string {
  const killed = NIGHTS.filter((n) => n.minutes !== null && n.minutes > limit).length
  if (killed > 0)
    return `Too short: the slow run of Wednesday was healthy, but it is stopped after ${limit} minutes. A retry would be stopped too.`
  return `Every healthy run ends in time. The hanging run holds its slot for ${limit} minutes, then it fails and can be retried.${limit > 60 ? ' A shorter timeout would free the slot earlier.' : ''}`
}
