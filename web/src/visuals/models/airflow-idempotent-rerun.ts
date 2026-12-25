// load_payments writes one day into payments_daily in three batches of 400 rows. The worker can
// die between any two statements; the retry starts the task from the beginning. What is left in
// the table depends on what was committed.
//
// Checked 2026-12-25:
// - insert_rows commits every commit_every rows, hook.run commits at its end:
//   https://github.com/apache/airflow/blob/main/providers/common/sql/src/airflow/providers/common/sql/hooks/sql.py
// - "with connection" commits at the end of the block and rolls back on an error:
//   https://www.psycopg.org/docs/usage.html#with-statement
// - a task whose heartbeats stop is failed or retried by the scheduler:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/tasks.html
// - clearing keeps the try number and allows all retries again, clear_task_instances:
//   https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/models/taskinstance.py
// Example values: 1,200 payments, retries=2. Simplified: the 5 minutes until the scheduler
// notices the dead worker, and retry_delay, are one step.
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export type Write = 'append' | 'delete-insert' | 'transaction'
export const BATCH = 400
export const BATCHES = 3
export const DAY_ROWS = BATCH * BATCHES
/** Tries with retries=2. */
export const TRIES = 3
/** Clearing is possible while all its tries still fit on the screen. */
const MAX_STARTS = 6

export interface Batch {
  /** 1 to 3: which rows of the day. */
  part: number
  /** The start of the task that wrote it. */
  start: number
}
type Statement = 'delete' | 'insert' | 'commit'

const PLAN: Record<Write, readonly Statement[]> = {
  append: ['insert', 'insert', 'insert'],
  'delete-insert': ['delete', 'insert', 'insert', 'insert'],
  transaction: ['delete', 'insert', 'insert', 'insert', 'commit'],
}

export interface LoadState {
  task: 'scheduled' | 'running' | 'up_for_retry' | 'success' | 'failed'
  /** The number of the current try. Clearing does not reset it. */
  tries: number
  /** The last try before the task is failed. */
  maxTries: number
  starts: number
  /** Statements this try has finished. */
  statement: number
  committed: readonly Batch[]
  /** Written in the open transaction; nobody else can see it. */
  open: readonly Batch[]
  /** The open transaction has deleted the committed rows. */
  deleting: boolean
  crashes: number
  /** Rows the first crashed try had written. */
  crashedAt: number | null
}
export type LoadEvent = { type: 'start' | 'statement' | 'crash' | 'clear' }

export const rows = (batches: readonly Batch[]) => batches.length * BATCH
export const isCopy = (batches: readonly Batch[], i: number) =>
  batches.findIndex((b) => b.part === batches[i]?.part) < i
const num = (n: number) => n.toLocaleString('en-US')

function tableNote(s: LoadState): string {
  const n = rows(s.committed)
  if (n === DAY_ROWS && !s.committed.some((_, i) => isCopy(s.committed, i)))
    return `The day has ${num(n)} rows, each one once.`
  return `The day has ${num(n)} rows, but only ${num(DAY_ROWS)} payments happened: ${num(n - DAY_ROWS)} are copies. The task is green, so nobody is told.`
}

function step(w: Write, s: LoadState, e: LoadEvent): Outcome<LoadState> | null {
  const plan = PLAN[w]
  switch (e.type) {
    case 'start': {
      if (s.task !== 'scheduled' && s.task !== 'up_for_retry') return null
      const n = rows(s.committed)
      return {
        state: { ...s, task: 'running', tries: s.tries + 1, starts: s.starts + 1, statement: 0 },
        note: `Try ${s.tries + 1} starts from the first line. A task does not know how far an earlier try came${n > 0 ? `, and ${num(n)} rows are already in the table` : ''}.`,
      }
    }
    case 'statement': {
      const what = s.task === 'running' ? plan[s.statement] : undefined
      if (!what) return null
      const after = { ...s, statement: s.statement + 1 }
      const last = after.statement === plan.length
      if (what === 'delete') {
        const n = rows(s.committed)
        return w === 'transaction'
          ? {
              state: { ...after, deleting: true },
              note: `BEGIN, then DELETE for this day${n > 0 ? `: ${num(n)} rows. Readers still see them until the commit` : '. There was nothing to delete'}.`,
            }
          : {
              state: { ...after, committed: [] },
              note:
                n > 0
                  ? `DELETE removes ${num(n)} rows and commits. Until the inserts are done, readers see too few rows.`
                  : 'DELETE commits. There was nothing to delete.',
            }
      }
      if (what === 'commit') {
        const state: LoadState = {
          ...after,
          committed: s.open,
          open: [],
          deleting: false,
          task: 'success',
        }
        return {
          state,
          note: `COMMIT. In one moment the new rows replace the old ones. ${tableNote(state)}`,
        }
      }
      const batch = {
        part: plan.slice(0, after.statement).filter((x) => x === 'insert').length,
        start: s.starts,
      }
      if (w === 'transaction')
        return {
          state: { ...after, open: [...s.open, batch] },
          note: `Batch ${batch.part} is written, but not committed. Only this transaction can see it.`,
        }
      const state: LoadState = {
        ...after,
        committed: [...s.committed, batch],
        task: last ? 'success' : 'running',
      }
      return {
        state,
        note: `Batch ${batch.part} is inserted and committed. ${last ? tableNote(state) : 'From now on it survives any crash.'}`,
      }
    }
    case 'crash': {
      if (s.task !== 'running') return null
      const failed = s.tries >= s.maxTries
      const written = rows(s.committed)
      return {
        state: {
          ...s,
          task: failed ? 'failed' : 'up_for_retry',
          open: [],
          deleting: false,
          crashes: s.crashes + 1,
          crashedAt: s.crashedAt ?? rows([...s.committed, ...s.open]),
        },
        note: `The worker is killed. ${
          w === 'transaction'
            ? `Postgres rolls the open transaction back: the day is exactly as before, ${num(written)} rows.`
            : `What was committed stays: ${num(written)} rows of this day.`
        } ${failed ? 'No retry is left, so the task is failed.' : 'The scheduler sets the task to up_for_retry.'}`,
      }
    }
    case 'clear':
      if ((s.task !== 'success' && s.task !== 'failed') || s.starts > MAX_STARTS - TRIES)
        return null
      return {
        state: { ...s, task: 'scheduled', maxTries: s.tries + TRIES, statement: 0 },
        note: 'Somebody clears the task in the UI to run it again. Clearing resets the state of the task and allows two retries again. It does not touch the table.',
      }
  }
}

const INITIAL: LoadState = {
  task: 'scheduled',
  tries: 0,
  maxTries: TRIES,
  starts: 0,
  statement: 0,
  committed: [],
  open: [],
  deleting: false,
  crashes: 0,
  crashedAt: null,
}

export function loadMachine(w: Write) {
  const base: Machine<LoadState, LoadEvent> = {
    initial: INITIAL,
    intro: `load_payments loads one day, ${num(DAY_ROWS)} payments, in three batches. Step forward: this night the worker will not survive.`,
    step: (s, e) => step(w, s, e),
    next: (s) => {
      if (s.crashes === 0 && s.starts === 1 && rows([...s.committed, ...s.open]) === 2 * BATCH)
        return { type: 'crash' }
      const type = (['start', 'statement'] as const).find((t) => step(w, s, { type: t }))
      return type ? { type } : null
    },
  }
  /** The table once the task has crashed after two batches and a retry has succeeded. */
  const outcome = (from: LoadState) => {
    let s = from
    for (;;) {
      const e = base.next(s)
      const out = e && base.step(s, e)
      if (!out) return rows(s.committed)
      s = out.state
    }
  }
  return predictOnce(base, {
    ask: (s) => {
      const before =
        s.crashes === 0 && s.starts === 1 && rows([...s.committed, ...s.open]) === 2 * BATCH
      const during =
        s.crashes === 1 && s.crashedAt === 2 * BATCH && s.starts <= 2 && s.task !== 'success'
      return before || during
        ? {
            text: 'the worker is killed after 800 rows, and the task is retried. How many rows does the day have in the end?',
            options: ['800', '1,200', '2,000'],
            answer: num(outcome(s)),
            why:
              w === 'append'
                ? 'The 800 committed rows stayed, and the retry added all 1,200.'
                : w === 'delete-insert'
                  ? 'The retry first deleted what the crashed try had left.'
                  : 'The crashed try left nothing, and the retry replaced the day in one commit.',
          }
        : null
    },
    // Only the last statement of the retry answers it.
    decides: (e, s) =>
      e.type === 'statement' && s.crashes === 1 && s.statement === PLAN[w].length - 1,
  })
}

const DELETE = ['delete = """DELETE FROM', '  payments_daily WHERE day=%s"""', '']
export const CODE: Record<Write, readonly string[]> = {
  append: ['hook.insert_rows(', '    "payments_daily", rows,', '    commit_every=400)'],
  'delete-insert': [
    ...DELETE,
    'hook.run(delete,',
    '    parameters=[day])  # commits',
    'hook.insert_rows(',
    '    "payments_daily", rows,',
    '    commit_every=400)',
  ],
  transaction: [
    ...DELETE,
    'with hook.get_conn() as conn:',
    '  with conn.cursor() as cur:',
    '    cur.execute(delete, [day])',
    '    for b in batched(rows, 400):',
    '      cur.executemany(insert, b)',
    '# the end of "with conn" commits',
  ],
}

const LINES: Record<Write, Record<Statement, number[]>> = {
  append: { delete: [], insert: [0, 1, 2], commit: [] },
  'delete-insert': { delete: [3, 4], insert: [5, 6, 7], commit: [] },
  transaction: { delete: [5], insert: [6, 7], commit: [8] },
}
export function codeLines(w: Write, s: LoadState, e: { type: string } | null): number[] {
  const done = PLAN[w][s.statement - 1]
  return e?.type === 'statement' && done ? LINES[w][done] : []
}
