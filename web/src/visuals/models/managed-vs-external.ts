// The catalog entry and the data files as two separate things. Checked against
// https://docs.databricks.com/aws/en/tables/managed (DROP on a managed table: files deleted by a
// purge after the recovery period, 7 days by default),
// https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-undrop-table (UNDROP
// for managed and external tables within that period, SHOW TABLES DROPPED),
// https://docs.databricks.com/aws/en/tables/convert-external-managed (SET MANAGED copies data and
// log; the external data is kept 14 days and then deleted by predictive optimization, if it is
// on, or by VACUUM) and https://docs.databricks.com/aws/en/tables/convert-to-managed-rollback
// (UNSET MANAGED within 14 days keeps later writes; the managed copy is deleted 7 days after it). Predictive optimization is assumed on. Days are examples.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Kind = 'managed' | 'external'

export interface TableState {
  /** What the table was created as. */
  created: Kind
  /** What it is now: SET MANAGED changes it. */
  kind: Kind
  entry: 'live' | 'dropped' | 'gone'
  /** Days since DROP. */
  dropped: number
  /** The data in Unity Catalog managed storage. */
  managed: 'none' | 'files' | 'old copy' | 'deleted'
  /** The data at s3://acme-raw/orders. */
  bucket: 'none' | 'files' | 'old copy' | 'deleted'
  /** Days since SET MANAGED, or null. */
  converted: number | null
  restored: boolean
}

export type TableEvent =
  | { type: 'set'; kind: Kind }
  | { type: 'drop' }
  | { type: 'undrop' }
  | { type: 'wait' }
  | { type: 'convert' }
  | { type: 'rollback' }
  | { type: 'erase' }

export const RECOVERY = 7
export const ROLLBACK = 14
export const STEP = 4

export const start = (kind: Kind): TableState => ({
  created: kind,
  kind,
  entry: 'live',
  dropped: 0,
  managed: kind === 'managed' ? 'files' : 'none',
  bucket: kind === 'external' ? 'files' : 'none',
  converted: null,
  restored: false,
})

/** Whether a query on the table returns rows now. */
export const readable = (s: TableState) =>
  s.entry === 'live' && (s.kind === 'managed' ? s.managed : s.bucket) === 'files'

const waiting = (s: TableState) =>
  s.entry === 'dropped' ||
  (s.entry === 'live' && s.converted !== null && s.converted < ROLLBACK && s.kind === 'managed')

function step(s: TableState, e: TableEvent): Outcome<TableState> | null {
  const to = (more: Partial<TableState>, note: string) => ({ state: { ...s, ...more }, note })
  switch (e.type) {
    case 'set':
      return {
        state: start(e.kind),
        note: `A new ${e.kind} table main.sales.orders with its data.`,
      }
    case 'drop':
      if (s.entry !== 'live') return null
      return to(
        { entry: 'dropped', dropped: 0 },
        'DROP TABLE takes the table out of the catalog. Queries fail at once. No data file has been deleted yet.',
      )
    case 'undrop':
      if (s.entry !== 'dropped') return null
      return to(
        { entry: 'live', dropped: 0, restored: true },
        (s.kind === 'managed' ? s.managed : s.bucket) === 'files'
          ? 'UNDROP TABLE puts the catalog entry back. The files never left, so queries work again.'
          : 'UNDROP TABLE puts the catalog entry back, but someone deleted the files, so queries fail.',
      )
    case 'wait': {
      if (!waiting(s)) return null
      const converted = s.converted === null ? null : Math.min(s.converted + STEP, ROLLBACK + 2)
      const oldGone = s.bucket === 'old copy' && converted !== null && converted >= ROLLBACK
      const bucket = oldGone ? 'deleted' : s.bucket
      const old = oldGone
        ? ` The ${ROLLBACK} days after SET MANAGED are over: the old copy in your bucket is deleted and there is no rollback.`
        : ''
      if (s.entry === 'live')
        return to(
          { converted, bucket },
          `${STEP} days pass: day ${converted} after SET MANAGED.${old}`,
        )
      const dropped = s.dropped + STEP
      if (dropped < RECOVERY)
        return to(
          { dropped, converted, bucket },
          `${STEP} days pass: day ${dropped} after DROP. UNDROP still works.${old}`,
        )
      const managed = s.kind === 'managed' ? 'deleted' : s.managed
      return to(
        { dropped, converted, bucket, managed, entry: 'gone' },
        `${
          s.kind === 'managed'
            ? `The ${RECOVERY}-day recovery period is over. UNDROP no longer works, and a background purge deletes the managed files.`
            : `The ${RECOVERY}-day recovery period is over. UNDROP no longer works, but Unity Catalog does not delete external files.`
        }${old}`,
      )
    }
    case 'convert':
      if (s.entry !== 'live' || s.kind !== 'external' || s.bucket !== 'files') return null
      return to(
        { kind: 'managed', managed: 'files', bucket: 'old copy', converted: 0 },
        `SET MANAGED copies the data to managed storage. The name stays. The files in your bucket are kept ${ROLLBACK} days for a rollback.`,
      )
    case 'rollback':
      if (s.entry !== 'live' || s.kind !== 'managed' || s.bucket !== 'old copy') return null
      return to(
        { kind: 'external', managed: 'old copy', bucket: 'files', converted: null },
        'UNSET MANAGED points the table back at your bucket, with the writes made since the conversion. Databricks deletes the managed copy 7 days later.',
      )
    case 'erase':
      if (s.bucket !== 'files') return null
      return to(
        { bucket: 'deleted' },
        'You delete the files in your bucket yourself. UNDROP restores a catalog entry, never deleted files.',
      )
  }
}

function next(s: TableState): TableEvent | null {
  if (waiting(s)) return { type: 'wait' }
  if (s.entry === 'live' && !s.restored && s.converted === null) return { type: 'drop' }
  return null
}

const RAW: Machine<TableState, TableEvent> = {
  initial: start('managed'),
  intro:
    'main.sales.orders is in the catalog, and its data is in files. Watch the two apart. Press Forward to drop it.',
  step,
  next,
}

export const MACHINE = predictOnce(RAW, {
  ask: (s) =>
    s.entry === 'dropped' && (s.kind === 'managed' ? s.bucket === 'none' : s.bucket === 'files')
      ? {
          text: `${RECOVERY + 1} days after this DROP, where are the data files?`,
          options: ['Still in storage', 'Deleted'],
          answer: s.kind === 'managed' ? 'Deleted' : 'Still in storage',
          why:
            s.kind === 'managed'
              ? 'Unity Catalog owns the files of a managed table and deletes them after the recovery period.'
              : 'DROP on an external table removes only the metadata. The files are yours.',
        }
      : null,
  decides: (e, s) => e.type === 'wait' && s.entry === 'dropped' && s.dropped + STEP >= RECOVERY,
})

export function code(s: TableState): { lines: string[]; current: number } {
  const lines = [
    'CREATE TABLE main.sales.orders',
    s.created === 'external' ? '  (id BIGINT)' : '  (id BIGINT);',
    ...(s.created === 'external' ? ["  LOCATION 's3://acme-raw/orders';"] : []),
    'DROP TABLE main.sales.orders;',
    'UNDROP TABLE main.sales.orders;',
    ...(s.created === 'external'
      ? ['ALTER TABLE main.sales.orders', '  SET MANAGED;', '  -- or: UNSET MANAGED;']
      : []),
  ]
  const at = (text: string) => lines.findIndex((l) => l.startsWith(text))
  const current =
    s.entry !== 'live'
      ? at('DROP')
      : s.converted !== null
        ? at('  SET MANAGED')
        : s.restored
          ? at('UNDROP')
          : 0
  return { lines, current }
}
