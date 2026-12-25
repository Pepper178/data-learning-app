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

// ---------- MERGE with a duplicate key ----------

export interface Change {
  id: number
  city: string
  at: string
}
export interface MergeState {
  source: readonly Change[]
  target: readonly { id: number; city: string }[]
  result: { updated: readonly number[]; inserted: readonly number[] } | { failed: number } | null
}
export type MergeEvent = { type: 'dedupe' } | { type: 'merge' }

export const MERGE: Machine<MergeState, MergeEvent> = {
  initial: {
    source: [
      { id: 7, city: 'Hue', at: '09:10' },
      { id: 7, city: 'Hanoi', at: '09:40' },
      { id: 9, city: 'Da Nang', at: '09:25' },
    ],
    target: [
      { id: 7, city: 'Can Tho' },
      { id: 8, city: 'Vinh' },
    ],
    result: null,
  },
  intro: 'One hour of CDC events: customer 7 moved twice, customer 9 is new. Run the MERGE.',
  step: (s, event) => {
    if (event.type === 'dedupe') {
      const source = s.source.filter((r) => !s.source.some((o) => o.id === r.id && o.at > r.at))
      if (source.length === s.source.length) return null
      return {
        state: { ...s, source, result: null },
        note: 'ROW_NUMBER() per customer_id, newest first, keeps one event per key. For customer 7 that is Hanoi.',
      }
    }
    if (s.result) return null
    const twice = s.target.find((t) => s.source.filter((r) => r.id === t.id).length > 1)
    if (twice)
      return {
        state: { ...s, result: { failed: twice.id } },
        note: `Customer ${twice.id} matches two source rows, and MERGE cannot know which one is right. The statement fails and commits nothing.`,
      }
    const known = new Set(s.target.map((t) => t.id))
    const updated = s.source.filter((r) => known.has(r.id))
    const inserted = s.source.filter((r) => !known.has(r.id))
    return {
      state: {
        ...s,
        target: [
          ...s.target.map((t) => ({
            id: t.id,
            city: updated.find((u) => u.id === t.id)?.city ?? t.city,
          })),
          ...inserted.map(({ id, city }) => ({ id, city })),
        ],
        result: { updated: updated.map((r) => r.id), inserted: inserted.map((r) => r.id) },
      },
      note: 'Customer 7 matches one row and is updated. Customer 9 matches none and is inserted. Both changes are in one commit.',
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
