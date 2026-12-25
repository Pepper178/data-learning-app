// One Postgres primary, one streaming replica and an app that moves order 1042 along. Checked
// against https://www.postgresql.org/docs/17/runtime-config-wal.html (what each synchronous_commit
// level waits for), .../docs/17/monitoring-stats.html (sent_lsn, flush_lsn, replay_lsn in
// pg_stat_replication), the PostgreSQL 17 source (xact.c: a waiting commit becomes visible on the
// primary only after SyncRepWaitForLSN; walreceiver.c: received WAL is flushed when the connection
// ends) and https://github.com/cloudnative-pg/cloudnative-pg/blob/main/docs/src/replication.md
// (synchronous, dataDurability required: writes stop when the needed replica is missing).
//
// Simplified on purpose:
// - Each update with its commit is one WAL record of 160 bytes; the LSNs are example values.
// - One client session, and no other traffic.
// - "Sent" and "received" are one step, and so are a restart and the replay of WAL on disk.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export type Mode = 'async' | 'sync-on' | 'remote-apply'
export const STATUS = ['pending', 'paid', 'packed', 'shipped'] as const

export interface Read {
  from: 'primary' | 'replica'
  /** Index in STATUS, or an error when nobody answers. */
  value: number | 'error'
  stale: boolean
}
/** All positions count WAL records: 0 is before the first update. */
export interface ReplicationState {
  written: number
  received: number
  flushed: number
  replayed: number
  /** The record whose COMMIT has not returned yet. */
  waiting: number | null
  /** The newest record whose COMMIT returned to the app. */
  acked: number
  primary: 'up' | 'dead'
  replica: 'up' | 'down' | 'promoted'
  read: Read | null
  /** 0 before the first read, then 1 and 2 in turn, so the drawing sees every read. */
  reads: 0 | 1 | 2
  readAfter: boolean
  /** Updates the app was told are saved, and that no server has any more. */
  lost: number
}
export type ReplicationEvent =
  | { type: 'write' }
  /** WAL travels, reaches the replica's disk, or is applied there. */
  | { type: 'send' }
  | { type: 'flush' }
  | { type: 'replay' }
  | { type: 'read'; from: 'primary' | 'replica' }
  /** The replica's node stops, or comes back. */
  | { type: 'replica' }
  | { type: 'crash' }
  | { type: 'promote' }

const LSN_BASE = 0x5000000
export const RECORD_BYTES = 0xa0
export const lsn = (n: number) => `0/${(LSN_BASE + n * RECORD_BYTES).toString(16).toUpperCase()}`

const START: ReplicationState = {
  written: 0,
  received: 0,
  flushed: 0,
  replayed: 0,
  waiting: null,
  acked: 0,
  primary: 'up',
  replica: 'up',
  read: null,
  reads: 0,
  readAfter: false,
  lost: 0,
}

/** What other sessions see on the primary: a commit that still waits is not visible yet. */
export const seenOnPrimary = (s: ReplicationState) =>
  s.waiting === null ? s.written : s.waiting - 1
/** The next step on the WAL's way to the replica, or null when it has everything. */
const travel = (s: ReplicationState): ReplicationEvent | null =>
  s.received < s.written
    ? { type: 'send' }
    : s.flushed < s.received
      ? { type: 'flush' }
      : s.replayed < s.flushed
        ? { type: 'replay' }
        : null

function replication(mode: Mode): Machine<ReplicationState, ReplicationEvent> {
  /** The COMMIT returns once the replica has reported the position it waits for. */
  const settle = (s: ReplicationState) => {
    const reached = mode === 'remote-apply' ? s.replayed : s.flushed
    if (s.waiting === null || reached < s.waiting) return { s, returned: false }
    return { s: { ...s, acked: s.waiting, waiting: null }, returned: true }
  }
  const RETURNED = ' The replica reports this position, and COMMIT returns to the app.'

  function read(s: ReplicationState, from: Read['from']) {
    const promoted = s.replica === 'promoted'
    if (from === 'replica' && promoted) return null
    const down = from === 'replica' ? s.replica === 'down' : s.primary === 'dead' && !promoted
    const value = down
      ? ('error' as const)
      : from === 'replica' || promoted
        ? s.replayed
        : seenOnPrimary(s)
    const stale = value !== 'error' && value < s.acked
    const state = {
      ...s,
      read: { from, value, stale },
      reads: s.reads === 1 ? (2 as const) : (1 as const),
      readAfter: promoted,
    }
    if (value === 'error')
      return {
        state,
        note: `The connection to the ${from} fails, so the app gets an error. It does not get an old value.`,
      }
    const word = STATUS[value]
    if (promoted)
      return {
        state,
        note:
          s.lost > 0
            ? `The new primary says ${word}. The app had been told that ${STATUS[s.acked]} was saved, and it is gone.`
            : `The new primary says ${word}. Every commit the app was told about is there.`,
      }
    if (stale)
      return {
        state,
        note: `The replica has replayed WAL up to ${lsn(s.replayed)}, so it says ${word}. The app has just saved ${STATUS[s.acked]}: it does not see its own write.`,
      }
    if (from === 'primary' && s.waiting !== null)
      return {
        state,
        note: `Another session reads ${word}. The new status is in the primary's WAL, but it becomes visible only when the waiting COMMIT returns.`,
      }
    return {
      state,
      note:
        from === 'primary'
          ? `The primary says ${word}: the newest committed status.`
          : `The replica says ${word}. It has replayed everything the app was told is saved.`,
    }
  }

  return {
    initial: START,
    intro:
      'Order 1042 is pending on both servers. Press Forward, or act yourself: the app writes, the WAL travels, and you decide when somebody reads or fails.',
    step(s, e) {
      const link = s.primary === 'up' && s.replica === 'up'
      switch (e.type) {
        case 'write': {
          if (s.primary === 'dead' || s.waiting !== null || s.written >= STATUS.length - 1)
            return null
          const n = s.written + 1
          const state =
            mode === 'async' ? { ...s, written: n, acked: n } : { ...s, written: n, waiting: n }
          const lead = `The app sets order 1042 to ${STATUS[n]}. The primary writes the WAL to its own disk, up to ${lsn(n)}`
          return {
            state,
            note:
              mode === 'async'
                ? `${lead}, and COMMIT returns at once. The replica has not seen it.`
                : s.replica === 'down'
                  ? `${lead}. COMMIT waits for a replica that is down, so the write hangs until one is back.`
                  : `${lead}. COMMIT waits until the replica has ${mode === 'sync-on' ? 'this WAL on disk' : 'applied this WAL'}.`,
          }
        }
        case 'send': {
          if (!link || s.received === s.written) return null
          return {
            state: { ...s, received: s.written },
            note: `The primary sends its WAL up to ${lsn(s.written)}. The replica has received it, but not yet flushed it to disk.`,
          }
        }
        case 'flush': {
          if (s.replica !== 'up' || s.flushed === s.received) return null
          const done = settle({ ...s, flushed: s.received })
          return {
            state: s.primary === 'up' ? done.s : { ...s, flushed: s.received },
            note: `The replica flushes the WAL to its disk: this commit is now on two disks.${
              s.primary === 'up' && done.returned ? RETURNED : ''
            } Queries on the replica do not see it yet.`,
          }
        }
        case 'replay': {
          if (s.replica !== 'up' || s.replayed === s.flushed) return null
          const next = { ...s, replayed: s.flushed }
          const done = s.primary === 'up' ? settle(next) : { s: next, returned: false }
          return {
            state: done.s,
            note: `The replica replays the WAL up to ${lsn(s.flushed)}. From now on its queries see ${STATUS[s.flushed]}.${done.returned ? RETURNED : ''}`,
          }
        }
        case 'read':
          return read(s, e.from)
        case 'replica': {
          if (s.replica === 'promoted') return null
          if (s.replica === 'up')
            return {
              state: { ...s, replica: 'down', received: s.flushed },
              note:
                s.primary === 'dead'
                  ? `The replica’s node stops too. No server is left to answer. What it had flushed, up to ${lsn(s.flushed)}, is safe on its disk.`
                  : s.waiting !== null
                    ? 'The replica’s node stops. The open COMMIT keeps waiting, and no other write can finish either.'
                    : `The replica’s node stops. What it had flushed, up to ${lsn(s.flushed)}, is safe on its disk. ${
                        mode === 'async'
                          ? 'Async commits do not notice.'
                          : 'The next COMMIT will wait for it.'
                      }`,
            }
          const back = { ...s, replica: 'up' as const, replayed: s.flushed }
          const done = s.primary === 'up' ? settle(back) : { s: back, returned: false }
          return {
            state: done.s,
            note: `The replica is back. It replays the WAL on its disk up to ${lsn(s.flushed)}${
              s.primary === 'up'
                ? ' and asks the primary for the rest.'
                : '. The primary is dead and cannot send more.'
            }${done.returned ? RETURNED : ''}`,
          }
        }
        case 'crash':
          if (s.primary === 'dead') return null
          return {
            state: { ...s, primary: 'dead' },
            note: `The primary dies, and its disk with it. ${
              s.waiting !== null
                ? 'The app waits for a COMMIT that never answers, so for that update it knows nothing.'
                : s.acked > s.received
                  ? `The app was told that ${STATUS[s.acked]} is saved, but that WAL never left the primary.`
                  : 'The replica has all the WAL the app was told about.'
            }`,
          }
        case 'promote': {
          if (s.primary === 'up' || s.replica !== 'up') return null
          const lost = Math.max(0, s.acked - s.received)
          return {
            state: {
              ...s,
              replica: 'promoted',
              flushed: s.received,
              replayed: s.received,
              waiting: null,
              lost,
            },
            note: `The replica applies all WAL it received, up to ${lsn(s.received)}, and becomes the primary. ${
              lost > 0
                ? `${lost === 1 ? 'One saved update is' : `${lost} saved updates are`} lost.`
                : s.acked > 0
                  ? 'No saved update is lost.'
                  : 'The app had not been told about any update yet.'
            }`,
          }
        }
      }
    },
    next(s) {
      if (s.primary === 'dead') {
        if (s.replica === 'down') return { type: 'replica' }
        if (s.replica === 'up') return { type: 'promote' }
        return s.readAfter ? null : { type: 'read', from: 'primary' }
      }
      if (s.replica === 'down') return { type: 'replica' }
      if (s.waiting !== null) return travel(s)
      if (s.written === 0) return { type: 'write' }
      if (s.written > 1) return { type: 'crash' }
      if (s.reads === 0) return { type: 'read', from: 'replica' }
      const more = travel(s)
      if (more) return more
      return s.read?.value === 1 ? { type: 'write' } : { type: 'read', from: 'replica' }
    },
  }
}

function ask(mode: Mode, s: ReplicationState): Ask | null {
  if (s.written !== 1 || s.acked !== 1 || s.reads > 0) return null
  if (s.replica !== 'up' || s.primary === 'dead') return null
  // Someone has already pushed the change through: nothing left to guess.
  if (mode !== 'remote-apply' && s.replayed > 0) return null
  return {
    text: 'COMMIT has returned. The app reads order 1042 from the replica now. What does it get?',
    options: ['pending', 'paid', 'an error'],
    answer: s.replayed > 0 ? 'paid' : 'pending',
    why:
      s.replayed > 0
        ? 'With remote_apply, COMMIT returned only after the replica had applied the change.'
        : mode === 'async'
          ? 'COMMIT waited only for the primary’s own disk.'
          : 'COMMIT waited for the WAL on the replica’s disk, not for the replay.',
  }
}

export function machine(mode: Mode) {
  return predictOnce(replication(mode), {
    ask: (s) => ask(mode, s),
    decides: (e) => e.type === 'read' && e.from === 'replica',
    place: 'databases',
  })
}

export function code(mode: Mode): string[] {
  return [
    'kind: Cluster   # CloudNativePG',
    'spec:',
    '  instances: 2  # with 1 replica',
    ...(mode === 'async'
      ? ['  # no synchronous block']
      : ['  postgresql:', '    synchronous:', '      method: any', '      number: 1']),
    '-- the app',
    'BEGIN;',
    ...(mode === 'remote-apply' ? ['SET LOCAL synchronous_commit =', '  remote_apply;'] : []),
    "UPDATE orders SET status = 'paid'",
    '  WHERE id = 1042;',
    'COMMIT;',
  ]
}
export function currentLines(mode: Mode, s: ReplicationState): number[] {
  const lines = code(mode)
  const at = (needle: string) => lines.findIndex((l) => l.includes(needle))
  const sync = at(mode === 'async' ? 'no synchronous' : 'number: 1')
  if (s.waiting !== null) return [sync, at('COMMIT')]
  return s.written === 0 ? [] : [sync]
}
