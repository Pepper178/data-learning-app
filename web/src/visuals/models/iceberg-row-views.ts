// Small views for the Learn steps of the row-level changes lesson. Checked against
// https://iceberg.apache.org/spec/ ("Deletion Vectors", "Position Delete Files", "Equality
// Delete Files", "Scan Planning"), https://iceberg.apache.org/docs/latest/spark-writes/
// (MERGE INTO) and https://iceberg.apache.org/docs/latest/maintenance/ (compaction).
import type { Machine } from '../kit/sim'

// ---------- One deleted row, two ways to write it ----------

export type WriteMode = 'cow' | 'mor'
/** Example sizes: one 512 MB file with 4 million orders, one of which is deleted. */
export const REWRITE: Record<WriteMode, { added: string; written: string; read: string }> = {
  cow: { added: 'data-2: 3,999,999 rows', written: '512 MB', read: 'data-2 and nothing else' },
  mor: {
    added: 'del-1: “row 1042 of data-1 is deleted”',
    written: '2 KB',
    read: 'data-1 and del-1, and drops row 1042',
  },
}

// ---------- What is inside each kind of delete ----------

export type DeleteKind = 'position' | 'vector' | 'equality'
export const DELETE_KINDS: Record<
  DeleteKind,
  { file: string; lines: readonly string[]; writer: string; reader: string }
> = {
  position: {
    file: 'del-1.parquet, format v2',
    lines: ['file_path        pos', 'data-1.parquet   1042', 'data-1.parquet   7311'],
    writer: 'The writer must first find the rows, so it reads before it writes.',
    reader: 'A reader opens it with data-1 and skips rows 1042 and 7311.',
  },
  vector: {
    file: 'dv-1.puffin, format v3',
    lines: ['referenced-data-file:', '  data-1.parquet', 'bits set: 1042, 7311'],
    writer:
      'The writer must first find the rows, and adds the bits of the old vector of data-1 to the new one.',
    reader: 'A reader loads one bitmap for data-1. There is never a second one to merge.',
  },
  equality: {
    file: 'eq-1.parquet, from Flink',
    lines: ['order_id', '42'],
    writer: 'The writer needs no lookup: it knows the key, and that is all it writes.',
    reader:
      'A reader compares the order_id of every row with 42, in every older file of the partition that may hold it.',
  },
}

// ---------- MERGE with a condition that is not unique ----------

export interface Stock {
  warehouse: 'North' | 'South'
  sku: string
  pieces: number
}
export interface MergeState {
  source: readonly Stock[]
  target: readonly Stock[]
  /** What the ON clause compares. */
  on: 'sku' | 'both'
  result: { updated: readonly string[]; inserted: readonly string[] } | { failed: string } | null
}
export type MergeEvent = { type: 'on' } | { type: 'merge' }
export const keyOf = (r: Stock) => `${r.warehouse} ${r.sku}`

export const MERGE: Machine<MergeState, MergeEvent> = {
  initial: {
    source: [
      { warehouse: 'North', sku: 'pen', pieces: 40 },
      { warehouse: 'South', sku: 'pen', pieces: 15 },
      { warehouse: 'South', sku: 'ink', pieces: 8 },
    ],
    target: [
      { warehouse: 'North', sku: 'pen', pieces: 52 },
      { warehouse: 'South', sku: 'pen', pieces: 20 },
    ],
    on: 'sku',
    result: null,
  },
  intro:
    'Tonight’s stock count: one row per warehouse and product. The MERGE compares only the product. Run it.',
  step: (s, event) => {
    if (event.type === 'on') {
      if (s.on === 'both') return null
      return {
        state: { ...s, on: 'both', result: null },
        note: 'The ON clause now compares warehouse and product, which together name one row.',
      }
    }
    if (s.result) return null
    const matches = (t: Stock) =>
      s.source.filter((r) => r.sku === t.sku && (s.on === 'sku' || r.warehouse === t.warehouse))
    const twice = s.target.find((t) => matches(t).length > 1)
    if (twice)
      return {
        state: { ...s, result: { failed: twice.sku } },
        note: `The row ${keyOf(twice)} matches the counts of both warehouses, and MERGE cannot choose one. The statement fails and commits nothing.`,
      }
    const known = new Set(s.target.map(keyOf))
    const inserted = s.source.filter((r) => !known.has(keyOf(r)))
    return {
      state: {
        ...s,
        target: [...s.target.map((t) => matches(t)[0] ?? t), ...inserted],
        result: {
          updated: s.source.filter((r) => known.has(keyOf(r))).map(keyOf),
          inserted: inserted.map(keyOf),
        },
      },
      note: 'Each pen row matches one count and is updated. South ink matches nothing and is inserted. All changes are in one commit.',
    }
  },
  next: () => null,
}

// ---------- Compaction while a query runs ----------

export interface CompactState {
  small: number
  /** Rewritten files, in MB. */
  big: readonly number[]
  /** Files the running query reads; null when none is running. */
  query: number | null
  /** Small files that only older snapshots list. */
  replaced: number
}
export type CompactEvent = { type: 'commit' } | { type: 'query' } | { type: 'compact' }
export const SMALL_MB = 2

export const COMPACT: Machine<CompactState, CompactEvent> = {
  initial: { small: 60, big: [], query: null, replaced: 0 },
  intro:
    'Flink commits one 2 MB file a minute. After an hour, a query opens 60 files to read 120 MB.',
  step: (s, event) => {
    const files = s.small + s.big.length
    switch (event.type) {
      case 'query':
        if (s.query !== null) return null
        return {
          state: { ...s, query: files },
          note: `A query starts on the current snapshot. It reads ${files} files, whatever is committed meanwhile.`,
        }
      case 'compact': {
        if (s.small === 0) return null
        const mb = s.small * SMALL_MB
        return {
          state: { ...s, small: 0, big: [...s.big, mb], replaced: s.replaced + s.small },
          note:
            `rewrite_data_files copies ${s.small} small files into one of ${mb} MB and commits. A new query opens ${s.big.length === 0 ? '1 file' : `${s.big.length + 1} files`}.` +
            (s.query === null ? '' : ` The running query still reads its ${s.query} files.`),
        }
      }
      case 'commit':
        if (files > 200) return null
        return {
          state: { ...s, small: s.small + 60 },
          note: `Another hour, another 60 small files. A new query opens ${files + 60} files.`,
        }
    }
  },
  next: () => null,
}
