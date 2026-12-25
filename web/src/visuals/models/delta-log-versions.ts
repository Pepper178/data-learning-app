// A Delta table as its log: commits add and remove data files, and the live files of a version
// are what you get by replaying the log. Checked against
// https://github.com/delta-io/delta/blob/master/PROTOCOL.md ("Checkpoints": for time travel the
// checkpoint must not be newer than the version), https://docs.databricks.com/aws/en/delta/history
// (time travel, RESTORE, the 7-day block on old versions of managed tables) and
// https://docs.databricks.com/aws/en/delta/vacuum.
//
// Simplified: a table without deletion vectors, 1,000 orders in a full file, short file names,
// and all commits on day 1. VACUUM's own entries in the history (VACUUM START and END) are left
// out. Databricks chooses when to write a checkpoint; here you do.
import { predictOnce } from './predict-once'

export interface DataFile {
  name: string
  /** The order ids in the file. */
  from: number
  to: number
}
export interface Commit {
  op: string
  adds: readonly DataFile[]
  removes: readonly DataFile[]
  day: number
}
export interface ReadResult {
  version: number
  restore: boolean
  /** null: it failed. */
  rows: number | null
  checkpoint: number | null
  replayed: readonly number[]
}
export interface DeltaState {
  day: number
  log: readonly Commit[]
  storage: readonly DataFile[]
  checkpoint: number | null
  nextFile: number
  read: ReadResult | null
}
export type DeltaEvent =
  | { type: 'write' }
  | { type: 'crash' }
  | { type: 'checkpoint' }
  | { type: 'read'; version: 'latest' | 1 }
  | { type: 'restore' }
  | { type: 'vacuum' }

const RETENTION_DAYS = 7
const FULL_FILE = 1000
const PAID_ORDER = 1500
const DELETE_ABOVE = 2500

export const latest = (s: DeltaState) => s.log.length - 1
export const rowsIn = (files: readonly DataFile[]) =>
  files.reduce((n, f) => n + f.to - f.from + 1, 0)
const has = (files: readonly DataFile[], f: DataFile) => files.some((x) => x.name === f.name)
const sameFiles = (a: readonly DataFile[], b: readonly DataFile[]) =>
  a.length === b.length && a.every((f) => has(b, f))
const names = (files: readonly DataFile[]) => files.map((f) => f.name).join(', ')
export const number = (n: number) => n.toLocaleString('en-US')

/** Replays the log: every add, minus every remove. */
export function liveFiles(log: readonly Commit[], version: number): DataFile[] {
  let live: DataFile[] = []
  for (const c of log.slice(0, version + 1))
    live = [...live.filter((f) => !has(c.removes, f)), ...c.adds]
  return live
}

export type Use = 'live' | 'old' | 'uncommitted'
export function statusOf(s: DeltaState, f: DataFile): Use {
  if (has(liveFiles(s.log, latest(s)), f)) return 'live'
  return s.log.some((c) => has(c.adds, f)) ? 'old' : 'uncommitted'
}

/** The highest order id any commit has added; a write that died does not count. */
const lastOrder = (s: DeltaState) => Math.max(0, ...s.log.flatMap((c) => c.adds.map((f) => f.to)))

const WRITES = ['CREATE', 'INSERT', 'UPDATE', 'DELETE'] as const
/** How many of them are done; a RESTORE between them is not one. */
const written = (s: DeltaState) => s.log.filter((c) => c.op !== 'RESTORE').length

/** The data files the next write makes, and the ones it takes out of the table. */
function nextWrite(s: DeltaState): Commit {
  const op = WRITES[written(s)] ?? 'INSERT'
  const live = liveFiles(s.log, latest(s))
  let id = s.nextFile
  const file = (from: number, to: number): DataFile => ({ name: `f${id++}`, from, to })
  if (op === 'CREATE' || op === 'INSERT') {
    const start = lastOrder(s) + 1
    const count = op === 'CREATE' ? 3 : 1
    const adds = Array.from({ length: count }, (_, i) =>
      file(start + i * FULL_FILE, start + (i + 1) * FULL_FILE - 1),
    )
    return { op, adds, removes: [], day: s.day }
  }
  const removes = live.filter((f) =>
    op === 'UPDATE' ? f.from <= PAID_ORDER && f.to >= PAID_ORDER : f.to > DELETE_ABOVE,
  )
  const adds = removes.flatMap((f) =>
    op === 'UPDATE'
      ? [file(f.from, f.to)]
      : f.from <= DELETE_ABOVE
        ? [file(f.from, DELETE_ABOVE)]
        : [],
  )
  return { op, adds, removes, day: s.day }
}

const WHY: Record<string, (c: Commit) => string> = {
  CREATE: (c) => `adds ${names(c.adds)} with ${number(rowsIn(c.adds))} orders`,
  INSERT: (c) => `adds ${names(c.adds)}. No other file changes`,
  UPDATE: (c) =>
    `takes ${names(c.removes)} out and adds ${names(c.adds)}: the same 1,000 orders with one changed. Parquet files are never edited`,
  DELETE: (c) =>
    `should remove order 2500 only, but someone typed > for =. ${names(c.removes)} leave the table, and ${names(c.adds)} keeps the orders up to 2500`,
}

/** Which checkpoint and commits a reader opens to know the files of a version. */
export function plan(s: DeltaState, version: number) {
  const checkpoint = s.checkpoint !== null && s.checkpoint <= version ? s.checkpoint : null
  const first = checkpoint === null ? 0 : checkpoint + 1
  return {
    checkpoint,
    replayed: Array.from({ length: version - first + 1 }, (_, i) => first + i),
  }
}

export const missing = (s: DeltaState, version: number) =>
  liveFiles(s.log, version).filter((f) => !has(s.storage, f))

/** Old versions of a managed table are refused past the retention, whatever is on storage. */
const tooOld = (s: DeltaState, version: number) =>
  version < latest(s) && s.day - (s.log[version]?.day ?? 0) > RETENTION_DAYS

const listed = (xs: readonly number[]) => xs.map((v) => `0000${v}.json`).join(', ')

function readVersion(s: DeltaState, version: number, restore: boolean) {
  const { checkpoint, replayed } = plan(s, version)
  const gone = missing(s, version)
  const failed = gone.length > 0 || tooOld(s, version)
  const files = liveFiles(s.log, version)
  const rows = failed ? null : rowsIn(files)
  const read: ReadResult = { version, restore, rows, checkpoint, replayed }
  if (failed)
    return {
      state: { ...s, read },
      note:
        gone.length > 0
          ? `The log still lists version ${version}, but VACUUM deleted ${names(gone)} from storage. ${restore ? 'RESTORE' : 'Time travel'} to it fails.`
          : `Version ${version} is older than the 7-day retention, so Databricks refuses it for a managed table.`,
    }
  const path =
    (checkpoint === null ? '' : `the checkpoint of version ${checkpoint}`) +
    (checkpoint !== null && replayed.length > 0 ? ' and then ' : '') +
    listed(replayed)
  const newer =
    s.checkpoint !== null && s.checkpoint > version
      ? ` The checkpoint is newer than version ${version}, so it cannot help.`
      : ''
  if (!restore)
    return {
      state: { ...s, read },
      note: `The reader replays ${path}: ${names(files)}, ${number(rowsIn(files))} orders.${newer} The table itself does not change.`,
    }
  const now = liveFiles(s.log, latest(s))
  const commit: Commit = {
    op: 'RESTORE',
    adds: files.filter((f) => !has(now, f)),
    removes: now.filter((f) => !has(files, f)),
    day: s.day,
  }
  return {
    state: { ...s, log: [...s.log, commit], read },
    note: `RESTORE writes a new commit, version ${s.log.length}, that lists the files of version ${version} again. No data is copied, and ${s.log.at(-1)?.op === 'DELETE' ? 'the bad DELETE' : 'every older commit'} stays in the history.`,
  }
}

function step(s: DeltaState, event: DeltaEvent) {
  switch (event.type) {
    case 'write': {
      if (written(s) >= WRITES.length) return null
      const commit = nextWrite(s)
      return {
        state: {
          ...s,
          log: [...s.log, commit],
          storage: [...s.storage, ...commit.adds],
          nextFile: s.nextFile + commit.adds.length,
          read: null,
        },
        note: `Version ${s.log.length}: the ${commit.op} ${WHY[commit.op]?.(commit) ?? ''}.`,
      }
    }
    case 'crash': {
      const pending = s.storage.some((f) => statusOf(s, f) === 'uncommitted')
      if (s.log.length === 0 || pending) return null
      const start = lastOrder(s) + 1
      const f = { name: `f${s.nextFile}`, from: start, to: start + FULL_FILE - 1 }
      return {
        state: { ...s, storage: [...s.storage, f], nextFile: s.nextFile + 1, read: null },
        note: `An INSERT wrote ${f.name} and died before its commit. The file is on storage, but no commit lists it, so the table is still version ${latest(s)}.`,
      }
    }
    case 'checkpoint':
      if (s.log.length === 0 || s.checkpoint === latest(s)) return null
      return {
        state: { ...s, checkpoint: latest(s), read: null },
        note: `A checkpoint sums up ${latest(s) === 0 ? 'version 0' : `versions 0 to ${latest(s)}`} in one Parquet file. Readers can start there instead of opening every JSON file. The commits stay.`,
      }
    case 'read': {
      const version = event.version === 'latest' ? latest(s) : event.version
      if (version < 0 || version > latest(s)) return null
      return readVersion(s, version, false)
    }
    case 'restore': {
      if (latest(s) < 2) return null
      if (sameFiles(liveFiles(s.log, 1), liveFiles(s.log, latest(s)))) return null
      // The docs block time travel to a version past the retention. They do not say what RESTORE
      // does while its files still exist, so that case is not offered.
      if (tooOld(s, 1) && missing(s, 1).length === 0) return null
      return readVersion(s, 1, true)
    }
    case 'vacuum': {
      if (s.log.length === 0 || s.day > RETENTION_DAYS) return null
      const kept = s.storage.filter((f) => statusOf(s, f) === 'live')
      const deleted = s.storage.filter((f) => !kept.includes(f))
      return {
        state: { ...s, day: s.day + 8, storage: kept, read: null },
        note:
          deleted.length === 0
            ? '8 days later, VACUUM finds no file outside the latest version, so it deletes nothing.'
            : `8 days later, VACUUM deletes ${names(deleted)}: not in the latest version, and past the 7-day retention. Every commit stays in the log.`,
      }
    }
  }
}

export const MACHINE = predictOnce<DeltaState, DeltaEvent>(
  {
    initial: { day: 1, log: [], storage: [], checkpoint: null, nextFile: 1, read: null },
    intro:
      'An empty folder. Each write puts Parquet files on storage, then adds one JSON file to _delta_log. Step forward and watch both.',
    step,
    next: (s): DeltaEvent | null => {
      if (written(s) === 3 && s.checkpoint === null && s.day === 1) return { type: 'checkpoint' }
      if (written(s) < WRITES.length) return { type: 'write' }
      const restored = s.log.at(-1)?.op === 'RESTORE'
      if (s.day === 1 && !restored) {
        if (s.read === null) return { type: 'read', version: 1 }
        return s.read.version === 1 ? { type: 'read', version: 'latest' } : { type: 'restore' }
      }
      if (s.day === 1) return { type: 'vacuum' }
      return s.read === null ? { type: 'read', version: 1 } : null
    },
  },
  {
    ask: (s, after) => {
      if (s.log.at(-1)?.op !== 'DELETE' || s.read !== null) return null
      const read = after({ type: 'read', version: 1 })?.read
      if (!read) return null
      const say = (n: number | null) => (n === null ? 'It fails' : `${number(n)} orders`)
      const now = rowsIn(liveFiles(s.log, latest(s)))
      const then = rowsIn(liveFiles(s.log, 1))
      return {
        text: `the table now has ${number(now)} orders. What does VERSION AS OF 1 return?`,
        options: [say(now), say(then), say(null)],
        answer: say(read.rows),
        why: 'It works as long as the files of version 1 are still on storage.',
      }
    },
    decides: (event) => event.type === 'read' && event.version === 1,
  },
)

/** The SQL so far and the line the last event ran. */
export function code(event: { type: string } | null, s: DeltaState) {
  const lines = [
    'CREATE TABLE orders AS SELECT ...;',
    'INSERT INTO orders SELECT ...;',
    "UPDATE orders SET status = 'paid'",
    '  WHERE order_id = 1500;',
    'DELETE FROM orders  -- a mistake',
    '  WHERE order_id > 2500;',
    '',
    'SELECT count(*) FROM orders;',
    'SELECT count(*) FROM orders',
    '  VERSION AS OF 1;',
    'RESTORE TABLE orders',
    '  TO VERSION AS OF 1;',
    'VACUUM orders;  -- 8 days later',
  ]
  const writes: Record<string, number[]> = {
    CREATE: [0],
    INSERT: [1],
    UPDATE: [2, 3],
    DELETE: [4, 5],
  }
  const current =
    event?.type === 'write'
      ? (writes[s.log.at(-1)?.op ?? ''] ?? [])
      : event?.type === 'crash'
        ? [1]
        : event?.type === 'read'
          ? s.read?.version === 1
            ? [8, 9]
            : [7]
          : event?.type === 'restore'
            ? [10, 11]
            : event?.type === 'vacuum'
              ? [12]
              : []
  return { lines, current }
}
