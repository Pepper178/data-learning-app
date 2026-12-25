// Small views for the Learn steps of the Iceberg metadata lesson. The tree and the table's
// contents come from the model in iceberg-commit.ts, after both writers have committed.
// Checked against https://iceberg.apache.org/spec/ ("Manifest Lists", "Scan Planning") and
// https://iceberg.apache.org/docs/latest/spark-queries/ (metadata tables).
import { startAt, type Machine } from '../kit/sim'
import {
  currentSnapshot,
  MACHINES,
  type AnyFile,
  type CommitEvent,
  type CommitState,
} from './iceberg-commit'

// ---------- A folder, with no table format ----------

export interface FolderState {
  files: readonly string[]
  /** How far the job that replaces the day has come. */
  done: number
  /** Rows the last query counted. */
  counted: number | null
}
export type FolderEvent = { type: 'job' } | { type: 'query' }

export const ROWS_PER_FILE = 100

export const FOLDER: Machine<FolderState, FolderEvent> = {
  initial: { files: ['old-1.parquet', 'old-2.parquet'], done: 0, counted: null },
  intro:
    'A job replaces this day: 200 old rows, then 200 corrected ones. Run the count between its steps.',
  step: (s, event) => {
    if (event.type === 'query') {
      const counted = s.files.length * ROWS_PER_FILE
      return {
        state: { ...s, counted },
        note: `The query lists the folder, finds ${s.files.length} files and counts ${counted} rows. The listing cannot tell it whether the job has finished.`,
      }
    }
    if (s.done === 0)
      return {
        state: { ...s, files: [], done: 1 },
        note: 'The job deletes the old files. The folder is empty, and that is what a listing shows.',
      }
    if (s.done > 2) return null
    const file = `new-${s.done}.parquet`
    return {
      state: { ...s, files: [...s.files, file], done: s.done + 1 },
      note: `The job writes ${file}. ${s.done === 1 ? 'One more is to come.' : 'The day is complete now.'}`,
    }
  },
  next: () => null,
}

// ---------- The tree, followed for one day ----------

const commit: CommitEvent[] = (['B', 'B', 'B', 'A', 'A', 'A'] as const).map((writer) => ({
  type: 'advance',
  writer,
}))

/** The table after both appends. */
export const TABLE: CommitState = startAt(MACHINES.race, commit, '').initial

const at = (name: string | undefined): AnyFile => {
  const file = TABLE.files.find((f) => f.name === name)
  if (!file) throw new Error(`No file ${name}`)
  return file
}

/** Days in each manifest: the range the manifest list stores for it. */
const DAYS: Record<string, readonly string[]> = {
  'a-m0.avro': ['12-05'],
  'b-m0.avro': ['12-04'],
  'm0.avro': ['12-01', '12-02', '12-03'],
}

const filesIn = (manifest: AnyFile) => manifest.refs.reduce((n, ref) => n + at(ref).count, 0)

export const LIST = at(currentSnapshot(TABLE).list)
export const MANIFESTS = LIST.refs.map((name) => {
  const days = DAYS[name] ?? []
  return {
    name,
    files: filesIn(at(name)),
    days,
    range: days.length > 1 ? `${days[0]} to ${days.at(-1)}` : (days[0] ?? ''),
    match: days.includes('12-05'),
  }
})
const TOTAL = MANIFESTS.reduce((n, m) => n + m.files, 0)
const MATCHING = MANIFESTS.filter((m) => m.match).reduce((n, m) => n + m.files, 0)

export interface WalkState {
  /** How many levels the query has read. */
  depth: number
}
const WALK_NOTES = [
  `The catalog answers with one name: ${TABLE.pointer}.`,
  `${TABLE.pointer} names the current snapshot, ${currentSnapshot(TABLE).id}, and its manifest list.`,
  `The manifest list names ${MANIFESTS.length} manifests and the range of days in each. Two cannot hold 12-05, so they are not opened.`,
  `The manifest that is left names ${MATCHING} data files. The query opens those, not all ${TOTAL.toLocaleString('en-US')}, and no folder was listed.`,
]

export const WALK: Machine<WalkState, { type: 'follow' }> = {
  initial: { depth: 0 },
  intro: "A query asks for order_date = '2026-12-05'. It knows only the table's name.",
  step: ({ depth }) => {
    const note = WALK_NOTES[depth]
    return note ? { state: { depth: depth + 1 }, note } : null
  },
  next: ({ depth }) => (depth < WALK_NOTES.length ? { type: 'follow' } : null),
}

// ---------- The moment of the swap ----------

export const SWAP = startAt<CommitState, CommitEvent>(
  MACHINES.one,
  [
    { type: 'start-query' },
    ...Array.from({ length: 4 }, (): CommitEvent => ({ type: 'advance', writer: 'A' })),
  ],
  'Writer A has written its files and 00004-a.json. The catalog still points at 00003.json, and a query is running.',
)

// ---------- Metadata tables ----------

export type MetaTable = 'snapshots' | 'manifests' | 'files'

export interface MetaView {
  sql: readonly string[]
  /** The file or files the engine reads to answer. */
  reads: string
  columns: readonly string[]
  rows: readonly (readonly string[])[]
}

const tableMetadata = at(TABLE.pointer)
const snapshots = tableMetadata.level === 'metadata' ? tableMetadata.snapshots : []
const addedBy = (id: number) => {
  const own = snapshots.find((x) => x.id === id)
  const first = own && at(at(own.list).refs[0])
  return { id: String(id), files: first ? String(filesIn(first)) : '', manifest: first?.name }
}
const added = snapshots.map((x) => addedBy(x.id))

export const META: Record<MetaTable, MetaView> = {
  snapshots: {
    sql: [
      'SELECT snapshot_id, parent_id,',
      "  summary['added-data-files']",
      '    AS added',
      'FROM orders.snapshots;',
    ],
    reads: `${TABLE.pointer}, which lists every snapshot`,
    columns: ['snapshot_id', 'parent_id', 'added'],
    rows: added.map((x, i) => [x.id, added[i - 1]?.id ?? 'NULL', x.files]),
  },
  manifests: {
    sql: [
      'SELECT path, added_snapshot_id,',
      '  added_data_files_count AS added',
      'FROM orders.manifests;',
    ],
    reads: `${LIST.name}, the current manifest list`,
    columns: ['path', 'added_snapshot_id', 'added'],
    rows: MANIFESTS.map((m) => [
      m.name,
      added.find((x) => x.manifest === m.name)?.id ?? '',
      String(m.files),
    ]),
  },
  files: {
    sql: [
      'SELECT partition.order_date,',
      '  count(*) AS files',
      'FROM orders.files',
      'GROUP BY 1 ORDER BY 1;',
    ],
    reads: `the ${MANIFESTS.length} manifests of the current snapshot`,
    columns: ['order_date', 'files'],
    rows: MANIFESTS.flatMap((m) =>
      m.days.map((day) => [`2026-${day}`, String(m.files / m.days.length)]),
    ).sort(([a = ''], [b = '']) => a.localeCompare(b)),
  },
}
