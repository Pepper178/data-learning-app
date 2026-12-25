// Row-level changes on an Iceberg table, file by file. Checked against
// https://iceberg.apache.org/spec/ ("Scan Planning", "Position Delete Files", "Equality Delete
// Files"), https://iceberg.apache.org/docs/latest/spark-procedures/ and the source:
// DeleteFileIndex (which deletes a reader applies), SparkWriteConf.deleteGranularity (Spark
// writes one position delete file per data file), SparkPositionDeltaWrite (a new delete file
// takes over the positions of the old one), BinPackRewriteFilePlanner (what is rewritten) and
// RemoveDanglingDeletesSparkAction, all at apache-iceberg-1.12.0.
//
// Simplified on purpose:
// - The table is unpartitioned, a full data file holds 4 rows, and names are short.
// - Manifests are left out: a commit is one new snapshot with its list of files.
// - Merge-on-read uses format v2. In v3 the positions are a deletion vector, and compaction
//   drops it in the commit that rewrites its data file.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Mode = 'cow' | 'pos' | 'eq'

export interface Row {
  id: number
  status: string
}
export interface DataFile {
  name: string
  /** Data sequence number: decides which delete files apply. */
  seq: number
  rows: readonly Row[]
}
export type DeleteFile = { name: string; seq: number } & (
  | { kind: 'pos'; file: string; positions: readonly number[] }
  | { kind: 'eq'; ids: readonly number[] }
)

export interface TableState {
  mode: Mode
  snapshot: number
  data: readonly DataFile[]
  deletes: readonly DeleteFile[]
  /** Files that the current snapshot no longer lists. */
  old: readonly string[]
  nextData: number
  nextDelete: number
  /** The last event, and the rows it wrote into data files. */
  last: { event: CowMorEvent['type']; rows: number } | null
  /** The result of a read of the current snapshot, until the next commit. */
  read: { files: number; rows: number } | null
}

export type CowMorEvent =
  | { type: 'update' }
  | { type: 'delete' }
  | { type: 'read' }
  | { type: 'compact' }
  | { type: 'compact-deletes' }

export const FULL = 4
const UPDATED = [2, 7]
const DELETED = 5
const NEXT_STATUS: Record<string, string> = { new: 'paid', paid: 'sent' }

/** Delete files a reader must open for this data file. */
export function deletesFor(s: TableState, file: DataFile): DeleteFile[] {
  const ids = file.rows.map((r) => r.id)
  return s.deletes.filter((d) =>
    d.kind === 'pos'
      ? d.file === file.name && file.seq <= d.seq
      : // Strictly older, and the min and max of both files must overlap.
        file.seq < d.seq &&
        Math.min(...d.ids) <= Math.max(...ids) &&
        Math.max(...d.ids) >= Math.min(...ids),
  )
}

/** The rows of a file, and which of them are left after merging the deletes that apply. */
export function merged(s: TableState, file: DataFile): { row: Row; pos: number; live: boolean }[] {
  const deletes = deletesFor(s, file)
  return file.rows.map((row, pos) => ({
    row,
    pos,
    live: !deletes.some((d) =>
      d.kind === 'pos' ? d.positions.includes(pos) : d.ids.includes(row.id),
    ),
  }))
}

export const liveRows = (s: TableState): Row[] =>
  s.data.flatMap((f) => merged(s, f).flatMap((m) => (m.live ? [m.row] : [])))

/** A delete file that no data file needs, but that the snapshot still lists. */
export const isDangling = (s: TableState, d: DeleteFile): boolean =>
  !s.data.some((f) => deletesFor(s, f).includes(d))

export const filesOpened = (s: TableState): number =>
  s.data.length + s.deletes.filter((d) => !isDangling(s, d)).length

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Changes rows: `change` returns the new version of a row, or null to delete it. */
function write(
  s: TableState,
  event: 'update' | 'delete',
  ids: readonly number[],
  change: (row: Row) => Row | null,
) {
  const touched = s.data.filter((f) => merged(s, f).some((m) => m.live && ids.includes(m.row.id)))
  if (touched.length === 0) return null
  const seq = s.snapshot + 1
  const next = { ...s, snapshot: seq, read: null }
  const names = touched.map((f) => f.name)

  if (s.mode === 'cow') {
    const rewritten = touched.map((f, i) => ({
      name: `data-${s.nextData + i}`,
      seq,
      rows: f.rows.flatMap((r) => (ids.includes(r.id) ? (change(r) ?? []) : [r])),
    }))
    const rows = rewritten.reduce((n, f) => n + f.rows.length, 0)
    return {
      state: {
        ...next,
        data: [...s.data.filter((f) => !touched.includes(f)), ...rewritten],
        old: [...s.old, ...names],
        nextData: s.nextData + rewritten.length,
        last: { event, rows },
      },
      note: `${names.join(' and ')} ${names.length === 1 ? 'holds' : 'hold'} a changed row, so Spark writes ${names.length === 1 ? 'that file' : 'both files'} again: ${plural(rows, 'row')} for ${plural(ids.length, 'changed order')}. The old files stay for older snapshots.`,
    }
  }

  const changed = liveRows(s)
    .filter((r) => ids.includes(r.id))
    .flatMap((r) => change(r) ?? [])
  const added: DataFile[] =
    changed.length > 0 ? [{ name: `data-${s.nextData}`, seq, rows: changed }] : []
  const base = {
    ...next,
    data: [...s.data, ...added],
    nextData: s.nextData + added.length,
    last: { event, rows: changed.length },
  }
  const rest =
    added.length > 0 ? ` The new versions go into the small file data-${s.nextData}.` : ''

  if (s.mode === 'eq')
    return {
      state: {
        ...base,
        deletes: [...s.deletes, { name: `del-${s.nextDelete}`, seq, kind: 'eq' as const, ids }],
        nextDelete: s.nextDelete + 1,
      },
      note: `Flink does not look up where the rows are. It writes del-${s.nextDelete}: in every older file, order ${ids.join(' and ')} is deleted.${rest}`,
    }

  // Spark reads the old positions of a touched file and writes one new delete file for it.
  const replaced = s.deletes.filter((d) => d.kind === 'pos' && names.includes(d.file))
  const written: DeleteFile[] = touched.map((f, i) => ({
    name: `del-${s.nextDelete + i}`,
    seq,
    kind: 'pos',
    file: f.name,
    positions: merged(s, f).flatMap((m) => (!m.live || ids.includes(m.row.id) ? [m.pos] : [])),
  }))
  return {
    state: {
      ...base,
      deletes: [...s.deletes.filter((d) => !replaced.includes(d)), ...written],
      old: [...s.old, ...replaced.map((d) => d.name)],
      nextDelete: s.nextDelete + written.length,
    },
    note:
      `Spark finds the rows and writes their positions: ${written.map((d) => d.name).join(' and ')} for ${names.join(' and ')}. No data file is rewritten.${rest}` +
      (replaced.length > 0
        ? ` The new delete file also takes over the positions from ${replaced.map((d) => d.name).join(' and ')}.`
        : ''),
  }
}

function compact(s: TableState) {
  const hasDeletes = (f: DataFile) => deletesFor(s, f).length > 0
  // Small files go along, but a few small files alone (under min-input-files) do not start it.
  const chosen = s.data.filter((f) => hasDeletes(f) || f.rows.length < FULL * 0.75)
  if (!chosen.some(hasDeletes)) return null
  const rows = chosen.flatMap((f) => merged(s, f).flatMap((m) => (m.live ? [m.row] : [])))
  // use-starting-sequence-number: new files count as old as the snapshot they were read from.
  const files = Array.from({ length: Math.ceil(rows.length / FULL) }, (_, i) => ({
    name: `data-${s.nextData + i}`,
    seq: s.snapshot,
    rows: rows.slice(i * FULL, (i + 1) * FULL),
  }))
  const data = [...s.data.filter((f) => !chosen.includes(f)), ...files]
  // The Flink scenario runs with remove-dangling-deletes: a second commit drops every delete
  // file that no scan needs. Without the option they stay listed.
  const dangling = s.deletes.filter((d) => isDangling({ ...s, data }, d))
  const dropped = s.mode === 'eq' ? dangling : []
  const after = { ...s, data, deletes: s.deletes.filter((d) => !dropped.includes(d)) }
  return {
    state: {
      ...after,
      snapshot: s.snapshot + (dropped.length > 0 ? 2 : 1),
      old: [...s.old, ...chosen.map((f) => f.name), ...dropped.map((d) => d.name)],
      nextData: s.nextData + files.length,
      last: { event: 'compact' as const, rows: rows.length },
      read: null,
    },
    note:
      `Compaction reads ${plural(chosen.length, 'data file')}, applies the deletes and writes the ${plural(rows.length, 'row')} that are left into ${files.map((f) => f.name).join(', ')}.` +
      (dropped.length > 0
        ? ' No data file needs the delete files now, so a second commit drops them.'
        : ` ${dangling.map((d) => d.name).join(', ')} ${dangling.length === 1 ? 'is' : 'are'} for files that are gone, but still listed.`),
  }
}

function step(s: TableState, event: CowMorEvent) {
  switch (event.type) {
    case 'update':
      if (!liveRows(s).some((r) => UPDATED.includes(r.id) && NEXT_STATUS[r.status])) return null
      return write(s, 'update', UPDATED, (r) => ({
        ...r,
        status: NEXT_STATUS[r.status] ?? r.status,
      }))
    case 'delete':
      return write(s, 'delete', [DELETED], () => null)
    case 'read': {
      if (s.read) return null
      const rows = liveRows(s).length
      const applied = filesOpened(s) - s.data.length
      return {
        state: {
          ...s,
          read: { files: filesOpened(s), rows },
          last: { event: event.type, rows: 0 },
        },
        note:
          `The query opens ${plural(s.data.length, 'data file')}` +
          (applied > 0
            ? ` and ${plural(applied, 'delete file')}, drops the deleted rows, and returns ${rows} orders.`
            : ` and no delete file, and returns ${rows} orders.`),
      }
    }
    case 'compact':
      return compact(s)
    case 'compact-deletes': {
      const gone = s.deletes.filter((d) => isDangling(s, d))
      if (s.mode !== 'pos' || gone.length === 0) return null
      const names = gone.map((d) => d.name)
      return {
        state: {
          ...s,
          snapshot: s.snapshot + 1,
          deletes: s.deletes.filter((d) => !gone.includes(d)),
          old: [...s.old, ...names],
          last: { event: event.type, rows: 0 },
          read: null,
        },
        note: `rewrite_position_delete_files drops the positions of data files that are gone. Nothing is left of ${names.join(', ')}, so the table stops listing ${gone.length === 1 ? 'it' : 'them'}.`,
      }
    }
  }
}

function next(s: TableState): CowMorEvent | null {
  if (!s.read) return { type: 'read' }
  const rows = liveRows(s)
  if (rows.some((r) => r.id === UPDATED[0] && r.status === 'new')) return { type: 'update' }
  if (rows.some((r) => r.id === DELETED)) return { type: 'delete' }
  for (const type of ['compact', 'compact-deletes'] as const) if (step(s, { type })) return { type }
  return null
}

// Order ids arrive in no order, so every file spans a wide range of ids.
const START: readonly DataFile[] = [1, 2, 3].map((n) => ({
  name: `data-${n}`,
  seq: 1,
  rows: Array.from({ length: FULL }, (_, i) => ({ id: n + i * 3, status: 'new' })),
}))

const machine = (mode: Mode): Machine<TableState, CowMorEvent> => ({
  initial: {
    mode,
    snapshot: 1,
    data: START,
    deletes: [],
    old: [],
    nextData: 4,
    nextDelete: 1,
    last: null,
    read: null,
  },
  intro:
    'The orders table: 12 orders in 3 data files. Each line is one row: its position in the file, the order and its status.',
  step,
  next,
})

const withQuestion = (mode: Mode) =>
  predictOnce(machine(mode), {
    ask: (s, after) => {
      if (mode === 'cow') {
        if (s.snapshot !== 1 || !s.read) return null
        return {
          text: 'an UPDATE changes orders 2 and 7. How many rows does the commit write?',
          options: ['2 rows', '8 rows', '12 rows'],
          answer: `${after({ type: 'update' })?.last?.rows ?? 0} rows`,
          why: 'A Parquet file cannot be edited, so every file with a changed row is written again in full.',
        }
      }
      if (s.snapshot !== 2 || s.read) return null
      return {
        text: 'the write was cheap. How many files must a full read open now?',
        options: [...new Set([3, s.data.length, filesOpened(s)])].map((n) => `${n} files`),
        answer: `${after({ type: 'read' })?.read?.files ?? 0} files`,
        why: 'The old rows are still in the old data files. Only the delete files tell the reader to drop them.',
      }
    },
    decides: (event) => event.type === (mode === 'cow' ? 'update' : 'read'),
  })

export const MACHINES = {
  cow: withQuestion('cow'),
  pos: withQuestion('pos'),
  eq: withQuestion('eq'),
}

const SETTING: Record<Mode, readonly string[]> = {
  cow: ['-- write.update.mode and', '-- write.delete.mode:', '--   copy-on-write (default)'],
  pos: ['-- write.update.mode and', '-- write.delete.mode:', '--   merge-on-read'],
  eq: ['-- Flink SQL; table property', '-- write.upsert.enabled = true'],
}

/** The statements, and the lines the last event ran. */
export function code(s: TableState): { lines: string[]; current: number[] } {
  const status = liveRows(s).find((r) => r.id === UPDATED[0])?.status === 'sent' ? 'sent' : 'paid'
  const blocks: [CowMorEvent['type'], string[]][] = [
    s.mode === 'eq'
      ? ['update', ['INSERT INTO orders VALUES', `  (2, '${status}'), (7, '${status}');`]]
      : ['update', ['UPDATE orders', `SET status = '${status}'`, 'WHERE order_id IN (2, 7);']],
    s.mode === 'eq'
      ? ['delete', ['-- from CDC: a delete event', '-- for order_id 5']]
      : ['delete', ['DELETE FROM orders', 'WHERE order_id = 5;']],
    ['read', ['SELECT * FROM orders;']],
    [
      'compact',
      [
        'CALL system.rewrite_data_files(',
        "  table => 'sales.orders',",
        '  options => map(',
        ...(s.mode === 'eq'
          ? ["    'delete-file-threshold', '1',", "    'remove-dangling-deletes',", "    'true'));"]
          : ["    'delete-file-threshold',", "    '1'));"]),
      ],
    ],
  ]
  if (s.mode === 'pos')
    blocks.push([
      'compact-deletes',
      [
        'CALL system.',
        '  rewrite_position_delete_files(',
        "  table => 'sales.orders',",
        '  options => map(',
        "    'rewrite-all', 'true'));",
      ],
    ])
  const lines = [...SETTING[s.mode]]
  const current: number[] = []
  for (const [event, text] of blocks) {
    if (s.last?.event === event) current.push(...text.map((_, i) => lines.length + i))
    lines.push(...text)
  }
  return { lines, current }
}
