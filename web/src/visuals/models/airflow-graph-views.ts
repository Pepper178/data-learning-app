// Small views for the Learn steps of de9-airflow/04-dependencies-and-trigger-rules. Sources as in
// airflow-trigger-rules.ts, and
// - branching and depends_on_past: https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dags.html
// - mapped tasks, zero items:
//   https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/dynamic-task-mapping.html
// Example values: the checks, the files and the account movements.
import type { Machine } from '../kit/sim'
import type { TaskState } from './airflow-trigger-rules'

/** Step 1: two checks end one after the other; every rule is judged after each of them. */
export interface ChecksState {
  rows: TaskState
  prices: TaskState
}
export type ChecksEvent = 'rowsOk' | 'pricesOk' | 'pricesFail'

export const checksMachine: Machine<ChecksState, ChecksEvent> = {
  initial: { rows: 'running', prices: 'running' },
  intro:
    'Both checks are running. Only always does not wait for them. End the checks and watch which rules are decided.',
  step: (s, e) => {
    if (e === 'rowsOk')
      return s.rows !== 'running'
        ? null
        : {
            state: { ...s, rows: 'success' },
            note:
              s.prices === 'running'
                ? 'One success is not enough for any of the waiting rules: check_prices can still fail.'
                : 'Both checks have ended, so every rule is decided now.',
          }
    if (s.prices !== 'running') return null
    const prices = e === 'pricesOk' ? 'success' : 'failed'
    return {
      state: { ...s, prices },
      note:
        s.rows !== 'running'
          ? 'Both checks have ended, so every rule is decided now.'
          : prices === 'failed'
            ? 'One failure decides most rules at once. Only all_done still waits for check_rows.'
            : 'One success is not enough for any of the waiting rules: check_rows can still fail.',
    }
  },
  next: () => null,
}

/** Step 2: what a branch task returns decides which direct downstream tasks are skipped. */
export const BRANCHES = {
  csv: { label: '"load_csv"', csv: true, json: false },
  json: { label: '"load_json"', csv: false, json: true },
  both: { label: 'both ids, as a list', csv: true, json: true },
  none: { label: 'None', csv: false, json: false },
} as const
export type Branch = keyof typeof BRANCHES

export function branchNote(b: Branch): string {
  if (b === 'both') return 'Both ids are in the list, so nothing is skipped.'
  if (b === 'none')
    return 'With None, all direct downstream tasks are skipped, and the skip spreads to the end.'
  const skipped = b === 'csv' ? 'load_json' : 'load_csv'
  const after = b === 'csv' ? 'index_json' : 'archive_csv'
  return `${skipped} is not in the returned value, so it is skipped. ${after} has the default rule all_success, so the skip spreads to it.`
}

/** Step 3: one instance per item, made when the list is known. */
export interface MapState {
  files: number | null
  instances: readonly { state: 'scheduled' | 'success' | 'failed'; tries: number }[]
}
export type MapEvent = 'three' | 'zero' | 'run' | 'retry'

export const mapMachine: Machine<MapState, MapEvent> = {
  initial: { files: null, instances: [] },
  intro:
    'The DAG file has one task load. How many instances it gets is not known before list_new_files has run.',
  step: (s, e) => {
    if (e === 'three' || e === 'zero')
      return s.files !== null
        ? null
        : e === 'zero'
          ? {
              state: { files: 0, instances: [] },
              note: 'The list is empty, so there is nothing to map: load is skipped.',
            }
          : {
              state: {
                files: 3,
                instances: Array.from({ length: 3 }, () => ({ state: 'scheduled', tries: 1 })),
              },
              note: 'The list has 3 paths. The scheduler creates 3 instances of load, one for each path.',
            }
    if (e === 'run')
      return s.instances[0]?.state !== 'scheduled'
        ? null
        : {
            state: {
              ...s,
              instances: s.instances.map((t, i) => ({
                ...t,
                state: i === 1 ? 'failed' : 'success',
              })),
            },
            note: 'load [1] fails, because its file is damaged. The other two are not touched by that.',
          }
    return s.instances[1]?.state !== 'failed'
      ? null
      : {
          state: {
            ...s,
            instances: s.instances.map((t, i) => (i === 1 ? { state: 'success', tries: 2 } : t)),
          },
          note: 'The partner sent the file again. Only load [1] runs a second time.',
        }
  },
  next: () => null,
}

/** Step 4: a balance that needs the day before. Day 2 fails. */
export const MOVES = [100, -30, 50, 20] as const
export const RIGHT = MOVES.map((_, i) => MOVES.slice(0, i + 1).reduce((a, b) => a + b, 0))
export interface PastState {
  days: readonly { state: 'success' | 'failed' | 'waits'; balance: number | null }[]
}
export type PastEvent = 'day' | 'fix'

export function pastMachine(dependsOnPast: boolean): Machine<PastState, PastEvent> {
  /** A run reads the newest balance there is. */
  const balance = (days: PastState['days'], i: number) =>
    (days.slice(0, i).findLast((d) => d.balance !== null)?.balance ?? 0) + (MOVES[i] ?? 0)
  return {
    initial: { days: [{ state: 'success', balance: RIGHT[0] ?? 0 }] },
    intro:
      'The balance of a day is the balance of the day before plus the movements. 1 Dec is done: 100.',
    step: ({ days }, e) => {
      const failed = days[1]?.state === 'failed'
      if (e === 'fix') {
        if (!failed) return null
        const fixed = [...days]
        for (let i = 1; i < fixed.length; i++)
          if (i === 1 || fixed[i]?.state === 'waits')
            fixed[i] = { state: 'success', balance: balance(fixed, i) }
        const wrong = fixed.some((d, i) => d.balance !== RIGHT[i])
        return {
          state: { days: fixed },
          note: wrong
            ? '2 Dec is right now. The later days ran before it and keep their wrong balance: somebody must find them and run them again.'
            : fixed.length > 2
              ? '2 Dec runs again and succeeds. The waiting days follow in order, and every balance is right.'
              : '2 Dec runs again and succeeds. No later day had started.',
        }
      }
      const i = days.length
      if (i >= MOVES.length) return null
      const date = `${i + 1} Dec`
      if (i === 1)
        return {
          state: { days: [...days, { state: 'failed', balance: null }] },
          note: '2 Dec fails: the bank file was not readable. No balance is written.',
        }
      if (failed && dependsOnPast)
        return {
          state: { days: [...days, { state: 'waits', balance: null }] },
          note: `${date} does not start: the same task of the day before did not succeed. The table is late, but not wrong.`,
        }
      const value = balance(days, i)
      return {
        state: { days: [...days, { state: 'success', balance: value }] },
        note:
          value === RIGHT[i]
            ? `${date} reads the balance of the day before and writes ${value}.`
            : days[i - 1]?.balance != null
              ? `${date} reads the wrong balance of the day before and writes ${value}; ${RIGHT[i]} would be right. The task is green.`
              : `${date} runs although 2 Dec is missing. It reads an older balance and writes ${value}; ${RIGHT[i]} would be right. The task is green.`,
      }
    },
    next: () => null,
  }
}
