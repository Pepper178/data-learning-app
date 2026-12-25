// Machines and data for the small views of the COPY INTO lesson. Checked against
// https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into (options, FILES, force)
// and https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/ (empty
// placeholder tables). Example files.
import type { Machine } from '../kit/sim'

/** Learn step 1: one new file each night, through COPY INTO and through a plain INSERT. */
export interface NightsState {
  /** Files in the folder; COPY INTO has loaded each of them once. */
  files: number
  /** Copies of a file that INSERT INTO has put into its table, all nights together. */
  inserted: number
  nights: number
}
export type NightsEvent = { type: 'night' }
export const NIGHTS: Machine<NightsState, NightsEvent> = {
  initial: { files: 3, inserted: 3, nights: 1 },
  intro:
    'On the first night both jobs loaded the same 3 files, 300 rows. Every night one more file lands, and both run again.',
  step: (s) => {
    if (s.nights >= 4) return null
    const files = s.files + 1
    return {
      state: { files, inserted: s.inserted + files, nights: s.nights + 1 },
      note: `COPY INTO finds ${s.files} files in its record and loads only ${files}.csv. INSERT INTO keeps no record, so it reads all ${files} files and adds ${files * 100} rows.`,
    }
  },
  next: () => null,
}

/** Learn step 2: a file as the reader sees it. Two columns, a semicolon between them. */
export const CSV = ['payment_id;amount', '501;40.00', '502;12.50'] as const
export function readCsv(header: boolean, semicolon: boolean) {
  const cells = CSV.map((line) => line.split(semicolon ? ';' : ','))
  const first = cells[0] ?? []
  return header
    ? { head: first, rows: cells.slice(1) }
    : { head: first.map((_, i) => `_c${i}`), rows: cells }
}

/** Learn step 3: an empty table gets its columns from the files. */
export interface SchemaState {
  /** null: the table does not exist yet. */
  columns: readonly string[] | null
  rows: number
  /** Files waiting in the folder, each with its header. */
  waiting: readonly (readonly string[])[]
  landed: boolean
}
export type SchemaEvent = { type: 'create' } | { type: 'copy' } | { type: 'land' }
export const SCHEMALESS: Machine<SchemaState, SchemaEvent> = {
  initial: { columns: null, rows: 0, waiting: [['payment_id', 'amount']], landed: false },
  intro: 'One file waits: its header is payment_id, amount. There is no table yet.',
  step: (s, event) => {
    if (event.type === 'create')
      return s.columns !== null
        ? null
        : {
            state: { ...s, columns: [] },
            note: 'The table exists now, but it has no columns. It is a placeholder for COPY INTO.',
          }
    if (event.type === 'land')
      return s.landed
        ? null
        : {
            state: {
              ...s,
              landed: true,
              waiting: [...s.waiting, ['payment_id', 'amount', 'currency']],
            },
            note: 'A file with one more column, currency, lands in the folder.',
          }
    if (s.columns === null || s.waiting.length === 0) return null
    const columns = [...new Set([...s.columns, ...s.waiting.flat()])]
    const added = columns.filter((c) => !s.columns?.includes(c))
    return {
      state: { ...s, columns, rows: s.rows + s.waiting.length * 100, waiting: [] },
      note:
        `mergeSchema lets the load add ${added.join(', ')} to the table.` +
        (s.rows > 0 ? ' The rows that were there get NULL in the new column.' : ''),
    }
  },
  next: () => null,
}

/** Learn step 4: DELETE, then force; the order of the two matters. */
export interface RepairState {
  copies: readonly ('old' | 'fixed')[]
}
export type RepairEvent = { type: 'delete' } | { type: 'force' }
export const REPAIR: Machine<RepairState, RepairEvent> = {
  initial: { copies: ['old'] },
  intro:
    'The table has the old rows of a.csv, and the fixed file waits in the folder. Try the two statements, also in the wrong order.',
  step: (s, event) => {
    if (event.type === 'delete')
      return s.copies.length === 0
        ? null
        : {
            state: { copies: [] },
            note: s.copies.includes('fixed')
              ? 'The DELETE finds rows by file name, so it removes the fixed rows as well. Load the file again.'
              : 'The old rows of a.csv are gone. The record still says that a.csv is loaded, so the load needs force.',
          }
    if (s.copies.length >= 2) return null
    return {
      state: { copies: [...s.copies, 'fixed'] },
      note:
        s.copies.length === 0
          ? 'Repaired: the fixed rows are in the table once.'
          : `force only adds rows. Now the ${s.copies.includes('old') ? 'old and the fixed' : 'fixed'} rows are ${s.copies.includes('old') ? 'both' : 'twice'} in the table.`,
    }
  },
  next: () => null,
}
