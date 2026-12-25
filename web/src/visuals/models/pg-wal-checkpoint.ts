// Shared buffers, WAL, a checkpoint and crash recovery, as in PostgreSQL 17. Checked against
// https://www.postgresql.org/docs/17/wal-intro.html, .../wal-configuration.html,
// .../wal-internals.html, .../wal-async-commit.html, and in the source src/backend/access/
// transam/README, xlog.c and xlogrecovery.c (REL_17_STABLE).
//
// Simplified on purpose:
// - An LSN is the record's number here; a real one is a byte offset such as 0/3A01F2C8.
// - Any flush writes all WAL inserted so far, which is what XLogFlush does when it can.
// - full_page_writes is on, so recovery first restores each page from its full image. That
//   is why replay needs no "is this change already on the page" check here.
// - No background writer, hint bits, vacuum or index pages.
import type { Machine } from '../kit/sim'

export type PageId = 7 | 9
export type Session = 'A' | 'B'

export interface Version {
  qty: number
  /** The transaction that wrote it; 0 is the row as loaded long ago. */
  xid: number
}

export interface Page {
  /** The last WAL record that changed the page. */
  lsn: number
  versions: readonly Version[]
}

export type WalRecord = { lsn: number } & (
  | { kind: 'update'; xid: number; page: PageId; version: Version; image: Page | null }
  | { kind: 'commit'; xid: number }
  | { kind: 'redo' }
  | { kind: 'checkpoint'; redo: number }
)

export interface CrashReport {
  /** Commits the client saw succeed whose commit record never reached disk. */
  lost: readonly number[]
  /** Transactions still open at the crash. */
  open: readonly number[]
  options: readonly string[]
  answer: string
  prediction?: string | null
  recovered: boolean
}

export interface WalState {
  phase: 'running' | 'crashed' | 'replaying'
  buffers: Partial<Record<PageId, Page & { dirty: boolean }>>
  disk: Record<PageId, Page>
  wal: readonly WalRecord[]
  /** WAL up to this LSN is on disk; the rest is only in the WAL buffers. */
  flushed: number
  /** pg_control on disk: where recovery starts. Moves only when a checkpoint completes. */
  redo: number
  /** A checkpoint in progress: its own redo point and the pages it still has to write. */
  checkpoint: { redo: number; todo: readonly PageId[] } | null
  open: Partial<Record<Session, number>>
  asyncCommit: boolean
  /** Commits the client was told succeeded. */
  acked: readonly number[]
  nextXid: number
  /** The last record recovery has replayed. */
  replayed: number
  crash: CrashReport | null
}

export type WalEvent =
  | { type: 'update'; session: Session }
  | { type: 'commit'; session: Session }
  | { type: 'set-async'; on: boolean }
  | { type: 'wal-writer' }
  /** The next phase of a checkpoint: start, write one page, or finish. */
  | { type: 'checkpoint' }
  | { type: 'crash' }
  | { type: 'predict'; value: string | null }
  /** The next phase of recovery: read pg_control, replay one record, or finish. */
  | { type: 'recover' }

export const PAGES: readonly PageId[] = [7, 9]
const PAGE_OF: Record<Session, PageId> = { A: 7, B: 9 }
/** Keeps the picture readable; updates stop here until Reset. */
const MAX_RECORDS = 24

export function lastLsn(s: WalState): number {
  return s.wal.at(-1)?.lsn ?? 0
}

/** During recovery, a commit after the redo point counts once it has been replayed. */
export function committed(s: WalState, xid: number): boolean {
  const known = (lsn: number) => s.phase !== 'replaying' || lsn < s.redo || lsn <= s.replayed
  return xid === 0 || s.wal.some((r) => r.kind === 'commit' && r.xid === xid && known(r.lsn))
}

/** What a query sees on the page: the newest version whose transaction committed. */
export function visibleQty(s: WalState, page: Page): number {
  return page.versions.findLast((v) => committed(s, v.xid))?.qty ?? 0
}

/** A newer version that queries ignore, because its transaction has not committed. */
export function hiddenVersion(s: WalState, page: Page): Version | undefined {
  const last = page.versions.at(-1)
  return last && !committed(s, last.xid) ? last : undefined
}

const changesData = (r: WalRecord) => r.kind === 'update' || r.kind === 'commit'

/** WAL records on disk that recovery would replay if the server stopped now. */
export function toReplay(s: WalState): number {
  return s.wal.filter((r) => r.lsn >= s.redo && r.lsn <= s.flushed && changesData(r)).length
}

export function dirtyPages(s: WalState): PageId[] {
  return PAGES.filter((p) => s.buffers[p]?.dirty)
}

const list = (xids: readonly number[]) => xids.map((x) => `T${x}`).join(' and ')

type Step = ReturnType<Machine<WalState, WalEvent>['step']>

function update(s: WalState, session: Session): Step {
  if (s.phase !== 'running' || s.wal.length >= MAX_RECORDS) return null
  const id = PAGE_OF[session]
  const xid = s.open[session] ?? s.nextXid
  const cached = s.buffers[id]
  const page = cached ?? s.disk[id]
  const newest = page.versions.at(-1)
  const version = { qty: (newest?.xid === xid ? newest.qty : visibleQty(s, page)) - 1, xid }
  const lsn = lastLsn(s) + 1
  // The first change after the newest redo point logs the whole page.
  const full = page.lsn < (s.checkpoint?.redo ?? s.redo)
  const after: Page = { lsn, versions: [...page.versions, version] }
  return {
    state: {
      ...s,
      buffers: { ...s.buffers, [id]: { ...after, dirty: true } },
      wal: [...s.wal, { lsn, kind: 'update', xid, page: id, version, image: full ? after : null }],
      open: { ...s.open, [session]: xid },
      nextXid: Math.max(s.nextXid, xid + 1),
    },
    note:
      (cached
        ? `T${xid} changes page ${id} in shared buffers only. `
        : `T${xid} reads page ${id} into shared buffers and changes it there. The data file keeps the old page. `) +
      `WAL record ${lsn} goes to the WAL buffers` +
      (full
        ? ' with a full image of the page, as this is its first change since the last redo point.'
        : ' and holds just the change.'),
  }
}

function commit(s: WalState, session: Session): Step {
  const xid = s.open[session]
  if (s.phase !== 'running' || xid === undefined) return null
  const lsn = lastLsn(s) + 1
  // synchronous_commit is set in session A only.
  const wait = session === 'B' || !s.asyncCommit
  return {
    state: {
      ...s,
      open: { ...s.open, [session]: undefined },
      wal: [...s.wal, { lsn, kind: 'commit', xid }],
      flushed: wait ? lsn : s.flushed,
      acked: [...s.acked, xid],
    },
    note: wait
      ? `T${xid} commits. The WAL is flushed to disk up to commit record ${lsn}, and only then does COMMIT return. No data page is written.`
      : `T${xid} commits, and COMMIT returns at once. Commit record ${lsn} is still only in memory: a crash before the WAL writer flushes it loses this commit.`,
  }
}

function checkpoint(s: WalState): Step {
  if (s.phase !== 'running') return null
  const lsn = lastLsn(s) + 1
  if (!s.checkpoint) {
    const todo = dirtyPages(s)
    return {
      state: { ...s, wal: [...s.wal, { lsn, kind: 'redo' }], checkpoint: { redo: lsn, todo } },
      note:
        `A checkpoint starts and marks its redo point at record ${lsn}. ` +
        (todo.length > 0
          ? `It must write every page that is dirty now: ${todo.join(' and ')}. `
          : 'No page is dirty, so it has none to write. ') +
        `Until it completes, a crash still recovers from ${s.redo}.`,
    }
  }
  const { redo, todo } = s.checkpoint
  const [id, ...rest] = todo
  const buffer = id && s.buffers[id]
  if (buffer) {
    const { lsn: pageLsn, versions } = buffer
    const walFirst = pageLsn > s.flushed
    const hidden = hiddenVersion(s, buffer)
    return {
      state: {
        ...s,
        flushed: walFirst ? lastLsn(s) : s.flushed,
        buffers: { ...s.buffers, [id]: { ...buffer, dirty: false } },
        disk: { ...s.disk, [id]: { lsn: pageLsn, versions } },
        checkpoint: { redo, todo: rest },
      },
      note:
        (walFirst
          ? `WAL first: record ${pageLsn} describes page ${id} and is not on disk yet, so the WAL is flushed. Then page ${id} is written to its data file.`
          : `Page ${id} is written to its data file and is clean again. Its WAL was already on disk.`) +
        (hidden ? ` The uncommitted change of T${hidden.xid} goes to disk with it.` : ''),
    }
  }
  return {
    state: {
      ...s,
      wal: [...s.wal, { lsn, kind: 'checkpoint', redo }],
      flushed: lsn,
      redo,
      checkpoint: null,
    },
    note: `Checkpoint record ${lsn} is flushed, and pg_control now points at redo point ${redo}. Recovery no longer needs the WAL before ${redo}, so its segments can be recycled.`,
  }
}

const describe = ([seven, nine]: readonly number[]) => `product 7 = ${seven}, product 9 = ${nine}`

/** The real outcome, mixed with what a stale file or a surviving open change would give. */
function guesses(before: WalState, after: WalState): string[] {
  const [sevens = [], nines = []] = PAGES.map((p) => {
    const right = visibleQty(after, after.disk[p])
    const others = [before.buffers[p], before.disk[p]].map((page) => page?.versions.at(-1)?.qty)
    const wrong = others.find((qty) => qty !== undefined && qty !== right)
    return [right, ...(wrong === undefined ? [] : [wrong])].sort((a, b) => b - a)
  })
  return sevens.flatMap((x) => nines.map((y) => describe([x, y])))
}

function crash(s: WalState): Step {
  if (s.phase === 'crashed') return null
  const down: WalState = {
    ...s,
    phase: 'crashed',
    buffers: {},
    wal: s.wal.filter((r) => r.lsn <= s.flushed),
    checkpoint: null,
    open: {},
    replayed: 0,
  }
  if (s.phase === 'replaying')
    return {
      state: down,
      note: `The server crashes during recovery. The WAL and pg_control are unchanged, so nothing more is lost: recovery starts again from ${s.redo}.`,
    }

  const after = recoverFully(down)
  return {
    state: {
      ...down,
      crash: {
        lost: s.acked.filter((xid) => !committed(down, xid)),
        open: Object.values(s.open).filter((xid) => xid !== undefined),
        answer: describe(PAGES.map((p) => visibleQty(after, after.disk[p]))),
        options: guesses(s, after),
        recovered: false,
      },
    },
    note:
      'Crash. Shared buffers and WAL buffers are gone, and every session is disconnected. The disk keeps the flushed WAL, the data files and pg_control.' +
      (s.checkpoint
        ? ' The checkpoint had not completed, so recovery ignores its redo point.'
        : ''),
  }
}

function recover(s: WalState): Step {
  if (s.phase === 'running') return null
  if (s.phase === 'crashed')
    return {
      state: { ...s, phase: 'replaying', replayed: s.redo - 1 },
      note: `The server restarts, sees it was not shut down properly, and reads pg_control: redo starts at ${s.redo}.`,
    }

  const record = s.wal.find((r) => r.lsn > s.replayed && changesData(r))
  if (record?.kind === 'update') {
    const { page: id, image, version, lsn, xid } = record
    const base = s.buffers[id] ?? s.disk[id]
    const page = image ?? { lsn, versions: [...base.versions, version] }
    const commits = s.wal.some((r) => r.kind === 'commit' && r.xid === xid)
    return {
      state: {
        ...s,
        replayed: lsn,
        buffers: { ...s.buffers, [id]: { ...page, dirty: true } },
      },
      note:
        `Replay record ${lsn}: ` +
        (image
          ? `the full image replaces page ${id}, whatever state the data file is in.`
          : `the change is applied to page ${id}.`) +
        (commits ? '' : ` T${xid} never committed, but its change is replayed too.`),
    }
  }
  if (record?.kind === 'commit')
    return {
      state: { ...s, replayed: record.lsn },
      note: `Replay record ${record.lsn}: T${record.xid} is marked committed, so queries will see its change.`,
    }

  const lsn = lastLsn(s) + 1
  const disk = { ...s.disk }
  const buffers = { ...s.buffers }
  for (const p of PAGES) {
    const page = buffers[p]
    if (!page) continue
    disk[p] = { lsn: page.lsn, versions: page.versions }
    buffers[p] = { ...page, dirty: false }
  }
  return {
    state: {
      ...s,
      phase: 'running',
      disk,
      buffers,
      wal: [...s.wal, { lsn, kind: 'checkpoint', redo: lsn }],
      flushed: lsn,
      redo: lsn,
      acked: s.acked.filter((xid) => !s.crash?.lost.includes(xid)),
      crash: s.crash && { ...s.crash, recovered: true },
    },
    note: `End of the WAL. A checkpoint writes the recovered pages, the redo point moves to ${lsn}, and the server accepts connections. On a real server, look for “redo starts at” and “redo done at” in the log.`,
  }
}

function recoverFully(down: WalState): WalState {
  let s = down
  for (let out = recover(s); out; out = recover(s)) s = out.state
  return s
}

export function why(report: CrashReport): string {
  const commits =
    report.lost.length > 0
      ? `COMMIT returned for ${list(report.lost)} before its WAL reached disk, so that change is lost, though the database is consistent.`
      : 'Every commit the client saw succeed had its WAL on disk, so nothing committed is lost.'
  const open =
    report.open.length > 0
      ? ` ${list(report.open)} never committed: queries ignore any version it left on a page, and vacuum removes it later.`
      : ''
  return commits + open
}

const loaded = (qty: number): Page => ({ lsn: 0, versions: [{ qty, xid: 0 }] })

export const machine: Machine<WalState, WalEvent> = {
  initial: {
    phase: 'running',
    buffers: {},
    disk: { 7: loaded(10), 9: loaded(20) },
    wal: [{ lsn: 1, kind: 'checkpoint', redo: 1 }],
    flushed: 1,
    redo: 1,
    checkpoint: null,
    open: {},
    asyncCommit: false,
    acked: [],
    nextXid: 801,
    replayed: 0,
    crash: null,
  },
  intro:
    'The server has just started. No page is cached, and the last checkpoint is WAL record 1. Press Forward, or act yourself: you can crash the server at any moment.',

  step(s, e) {
    switch (e.type) {
      case 'update':
        return update(s, e.session)
      case 'commit':
        return commit(s, e.session)
      case 'set-async':
        if (s.phase !== 'running' || s.asyncCommit === e.on) return null
        return {
          state: { ...s, asyncCommit: e.on },
          note: e.on
            ? 'Session A sets synchronous_commit = off: its commits no longer wait for the WAL flush.'
            : 'Session A sets synchronous_commit = on: its commits wait for the WAL flush.',
        }
      case 'wal-writer':
        if (s.phase !== 'running' || s.flushed === lastLsn(s)) return null
        return {
          state: { ...s, flushed: lastLsn(s) },
          note: 'The WAL writer flushes the WAL buffers to disk, including records of open transactions. It wakes every wal_writer_delay (200 ms by default).',
        }
      case 'checkpoint':
        return checkpoint(s)
      case 'crash':
        return crash(s)
      case 'predict':
        if (s.phase !== 'crashed' || !s.crash || s.crash.prediction !== undefined) return null
        return {
          state: { ...s, crash: { ...s.crash, prediction: e.value } },
          note: 'Now restart the server and watch recovery.',
        }
      case 'recover':
        return recover(s)
    }
  },

  next(s) {
    // With a single possible outcome there is nothing to predict.
    const ask = s.crash && s.crash.options.length > 1 && s.crash.prediction === undefined
    if (s.phase === 'crashed' && ask) return null
    if (s.phase !== 'running') return { type: 'recover' }
    if (s.crash) return null
    if (s.checkpoint) return { type: 'checkpoint' }
    if (s.open.A !== undefined) return { type: 'commit', session: 'A' }
    const updated = (page: PageId, since: number) =>
      s.wal.some((r) => r.kind === 'update' && r.page === page && r.lsn > since)
    if (!updated(7, s.redo)) return { type: 'update', session: 'A' }
    if (s.redo > 1) return { type: 'crash' }
    return updated(9, 0) ? { type: 'checkpoint' } : { type: 'update', session: 'B' }
  },
}

/** Sessions A and B and the checkpoint, as you would type them. */
export function code(asyncCommit: boolean): string[] {
  return [
    '-- session A',
    `SET synchronous_commit = ${asyncCommit ? 'off' : 'on'};`,
    'BEGIN;',
    'UPDATE inventory SET qty = qty - 1',
    '  WHERE product_id = 7;',
    'COMMIT;',
    '-- session B',
    'BEGIN;',
    'UPDATE inventory SET qty = qty - 1',
    '  WHERE product_id = 9;',
    'COMMIT;',
    'CHECKPOINT;  -- session C',
  ]
}

export function currentLines(e: WalEvent | null): number[] {
  switch (e?.type) {
    case 'set-async':
      return [1]
    case 'update':
      return e.session === 'A' ? [3, 4] : [8, 9]
    case 'commit':
      return e.session === 'A' ? [5] : [10]
    case 'checkpoint':
      return [11]
    default:
      return []
  }
}
