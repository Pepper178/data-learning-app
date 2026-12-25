// Small views for "Failures and recovery". Checked against
// https://www.postgresql.org/docs/17/app-pgdump.html and .../docs/17/continuous-archiving.html,
// https://www.gnu.org/software/gzip/manual/gzip.html (-t tests the compressed file, not what was
// put in it), pg_dump_sort.c in the PostgreSQL source (definitions, then rows, then indexes). Durations, sizes, names and row counts are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. A timeout has many causes and one look ----------

export type Cause = 'request' | 'crash' | 'reply' | 'slow'
export const TIMEOUT_S = 10
export const CAUSES: Record<Cause, { label: string; server: string; done: boolean; word: string }> =
  {
    request: {
      label: 'Request lost',
      server: 'never saw the request',
      done: false,
      word: 'nothing done',
    },
    crash: {
      label: 'Server crashed',
      server: 'was killed halfway, before its commit',
      done: false,
      word: 'nothing kept',
    },
    reply: {
      label: 'Reply lost',
      server: 'created staging and answered',
      done: true,
      word: 'done',
    },
    slow: {
      label: 'Server too slow',
      server: `is still busy, and finishes after ${TIMEOUT_S + 4} s`,
      done: true,
      word: 'done later',
    },
  }

// ---------- 2. Replace by key, statement by statement ----------

export const BATCH = [501, 502, 503] as const
export interface RetryState {
  /** Copies of each batch row in the table. */
  copies: number
  /** Statements of this run that have committed. */
  done: 0 | 1 | 2
  runs: number
}
export interface RetryEvent {
  type: 'statement' | 'again'
}
export const RETRY: Machine<RetryState, RetryEvent> = {
  initial: { copies: 1, done: 0, runs: 1 },
  intro:
    'The model has already loaded these three orders once, but its reply was lost, so Airflow runs it again. Run its two statements and watch what readers count.',
  step(s, e) {
    if (e.type === 'again')
      return s.done === 0 || s.runs >= 9
        ? null
        : {
            state: { ...s, done: 0, runs: s.runs + 1 },
            note:
              s.done === 1
                ? 'The run stops between its statements, and the retry starts from the top. The rows are still missing until its insert commits.'
                : 'One more run starts from the top. The table has one copy of each order, as before.',
          }
    if (s.done === 0)
      return {
        state: { ...s, copies: 0, done: 1 },
        note:
          s.copies === 0
            ? 'The delete finds no rows with these keys. That is fine: deleting nothing is not an error.'
            : 'The delete commits. Until the insert commits too, readers miss three orders.',
      }
    if (s.done === 1)
      return {
        state: { ...s, copies: 1, done: 2 },
        note: 'The insert commits: one copy of each order. However often the pair runs, it ends here.',
      }
    return null
  },
  next: () => null,
}

// ---------- 3. RPO looks back, RTO looks forward ----------

export const DUMP_EVERY = 6
/** Hours to notice and decide, and to load one GB of dump. */
const REACT_H = 0.5
const HOURS_PER_10_GB = 0.5
export function outage(failAt: number, sizeGb: number) {
  const lastDump = Math.floor(failAt / DUMP_EVERY) * DUMP_EVERY
  return {
    lastDump,
    lostH: failAt - lastDump,
    downH: REACT_H + (sizeGb / 10) * HOURS_PER_10_GB,
  }
}

// ---------- 4. What each check of a dump can see ----------

export type DumpCheck = 'list' | 'gzip' | 'restore'
/** pg_dump was killed near the end; gzip closed the file properly. */
export const DUMP_CHECKS: Record<
  DumpCheck,
  { label: string; lines: readonly string[]; found: boolean; note: string }
> = {
  list: {
    label: 'List the file',
    lines: ['$ mc ls silo/backups/metabase/', '48MiB metabase-2026-12-08.sql.gz'],
    found: false,
    note: 'The file is there and has a normal size. That says nothing about what is in it.',
  },
  gzip: {
    label: 'Test the compression',
    lines: ['$ gzip -t metabase.sql.gz', '$ echo $?', '0'],
    found: false,
    note: 'The compressed file is whole. gzip packed all it was given, but it was given only part of the dump.',
  },
  restore: {
    label: 'Restore and compare',
    lines: [
      '$ scripts/pg-restore-check.sh \\',
      '    metabase',
      'table             live  restored',
      'core_user           41        41',
      'report_card        212       212',
      'report_dashboard    37         0',
    ],
    found: true,
    note: 'pg_dump writes all table definitions first and the rows after them. It was stopped before the last rows, so a table comes back empty. Only a restore reads the dump the way a real recovery would.',
  },
}

// ---------- 5. A copy helps when it does not share the failure ----------

export type Loss = 'disk' | 'vm' | 'update'
export interface Copy {
  name: string
  where: string
  has: Record<Loss, string>
  usable: Record<Loss, boolean>
}
export const LOSSES: Record<Loss, { label: string; sum: string }> = {
  disk: {
    label: 'The database disk dies',
    sum: 'Three copies are left. The replica is the fastest and newest one.',
  },
  vm: {
    label: 'The VM is lost',
    sum: 'Everything on the VM shares its fate, however many copies there were. One copy is left.',
  },
  update: {
    label: 'UPDATE without WHERE',
    sum: 'All machines are healthy and the data is wrong. Only copies that are not updated at once still have the old prices.',
  },
}
export const COPIES: readonly Copy[] = [
  {
    name: 'Primary',
    where: 'VM, disk 1',
    has: { disk: 'gone', vm: 'gone', update: 'wrong prices' },
    usable: { disk: false, vm: false, update: false },
  },
  {
    name: 'Replica',
    where: 'VM, disk 2',
    has: { disk: 'has every commit', vm: 'gone', update: 'wrong prices too' },
    usable: { disk: true, vm: false, update: false },
  },
  {
    name: 'Backup in Silo',
    where: 'VM, disk 3',
    has: { disk: 'as of last night', vm: 'gone', update: 'old prices, last night' },
    usable: { disk: true, vm: false, update: true },
  },
  {
    name: 'Off-site bucket',
    where: 'another machine',
    has: { disk: 'as of last night', vm: 'as of last night', update: 'old prices, last night' },
    usable: { disk: true, vm: true, update: true },
  },
]
