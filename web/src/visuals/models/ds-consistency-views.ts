// Small views for "Replication and consistency". Checked against
// https://www.postgresql.org/docs/17/runtime-config-wal.html (table 19.1, synchronous_commit),
// https://www.postgresql.org/docs/17/hot-standby.html (a standby shows a change once the commit
// record is replayed), https://github.com/cloudnative-pg/cloudnative-pg/blob/main/docs/src/failover.md
// and https://github.com/kubernetes/git-sync (--period, pull at an interval).
// Orders, quantities and times are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. One instance or three ----------

export interface FailoverState {
  instances: 1 | 3
  /** The instance that takes writes, or null while there is none. */
  primary: 1 | 2 | null
  nodeUp: boolean
}
export interface FailoverEvent {
  type: 'lose' | 'promote' | 'back'
}
export const failover = (instances: 1 | 3): Machine<FailoverState, FailoverEvent> => ({
  initial: { instances, primary: 1, nodeUp: true },
  intro: `Node 1 runs the primary, ${instances === 1 ? 'the only instance' : 'and two more nodes run a replica each'}. Take node 1 away and see when the services work again.`,
  step(s, e) {
    if (e.type === 'lose') {
      if (!s.nodeUp) return null
      const wasPrimary = s.primary === 1
      return {
        state: { ...s, nodeUp: false, primary: wasPrimary ? null : s.primary },
        note: !wasPrimary
          ? 'Node 1 is lost again, but it held only a replica. Nobody notices.'
          : s.instances === 1
            ? 'The only Postgres is gone, and every service that needs it stops. Nothing can take over: you wait for the node.'
            : 'The primary is gone and every service stops, but two copies are running.',
      }
    }
    if (e.type === 'promote') {
      if (s.primary !== null || s.instances === 1) return null
      return {
        state: { ...s, primary: 2 },
        note: 'The operator promotes the replica that is furthest along and points platform-pg-rw at it. The services reconnect: seconds, not hours.',
      }
    }
    if (s.nodeUp) return null
    return {
      state: { ...s, nodeUp: true, primary: s.primary ?? 1 },
      note:
        s.primary === null
          ? 'Node 1 is back, Postgres recovers from its own WAL and the services work again. The outage lasted as long as the node was away.'
          : 'Node 1 is back. Its Postgres joins as a replica of the new primary.',
    }
  },
  next: () => null,
})

// ---------- 2. A lagging replica shows an older state, never a mixed one ----------

export const WAL = [
  'insert order 1077',
  'inventory: product 7, 9 → 8',
  'COMMIT T31',
  'insert order 1078',
  'inventory: product 7, 8 → 7',
  'COMMIT T32',
] as const
export interface OrderState {
  /** WAL records the replica has replayed. */
  replayed: number
}
export interface OrderEvent {
  type: 'replay'
}
/** What a query on the replica sees: whole transactions only. */
export function replicaView(replayed: number) {
  const committed = Math.floor(replayed / 3)
  return { orders: 2 + committed, stock: 9 - committed }
}
export const REPLAY: Machine<OrderState, OrderEvent> = {
  initial: { replayed: 0 },
  intro:
    'Two sales are committed on the primary. Each one inserts an order and takes one item from stock. Replay their WAL on the replica and watch the two numbers.',
  step(s) {
    if (s.replayed === WAL.length) return null
    const replayed = s.replayed + 1
    const v = replicaView(replayed)
    return {
      state: { replayed },
      note:
        replayed % 3 === 0
          ? `The commit record is replayed, so both changes appear together: ${v.orders} orders, stock ${v.stock}.`
          : `The record is applied, but its commit has not been replayed. Queries still see ${v.orders} orders and stock ${v.stock}, which fit together.`,
    }
  },
  next: () => ({ type: 'replay' }),
}

// ---------- 3. How far COMMIT waits ----------

export type Level = 'local' | 'remote_write' | 'on' | 'remote_apply'
export const STAGES = [
  { place: 'Primary: WAL on disk', ms: 1 },
  { place: 'Replica: WAL received', ms: 3 },
  { place: 'Replica: WAL on disk', ms: 5 },
  { place: 'Replica: change applied', ms: 60 },
] as const
export const LEVELS: Record<Level, { stages: number; gives: string }> = {
  local: { stages: 1, gives: 'If the primary’s disk dies now, this commit can be lost.' },
  remote_write: {
    stages: 2,
    gives:
      'The replica has it, but perhaps only in memory: a power cut on both machines could lose it.',
  },
  on: {
    stages: 3,
    gives: 'It is on two disks. This is the default when a synchronous replica is set.',
  },
  remote_apply: {
    stages: 4,
    gives:
      'It is on two disks and visible on the replica. If the replay is slow, every commit is slow.',
  },
}

// ---------- 4. Two replicas, two positions ----------

/** Unread notifications after each change on the primary. */
export const COUNTS = [12, 8, 5] as const
export interface MonotonicState {
  sticky: boolean
  /** Positions of the two replicas in COUNTS. */
  at: readonly [number, number]
  turn: number
  seen: readonly { replica: number; value: number }[]
}
export interface MonotonicEvent {
  type: 'read' | 'catch-up' | 'stick'
}
export const MONOTONIC: Machine<MonotonicState, MonotonicEvent> = {
  initial: { sticky: false, at: [2, 0], turn: 0, seen: [] },
  intro:
    'The number of open incidents falls on the primary: 12, then 8, then 5. One replica is up to date, the other is behind. Reload the page a few times.',
  step(s, e) {
    if (e.type === 'stick')
      return {
        state: { ...s, sticky: !s.sticky, turn: 0 },
        note: s.sticky
          ? 'Reads are spread over both replicas again.'
          : 'This user now always reads from replica 1. The value can be old, but it never goes back in time.',
      }
    if (e.type === 'catch-up') {
      if (s.at[1] === COUNTS.length - 1) return null
      const at = s.at[1] + 1
      return {
        state: { ...s, at: [s.at[0], at] },
        note: `Replica 2 replays one more change and is now at ${COUNTS[at]}.${at === COUNTS.length - 1 ? ' Both replicas agree, until the next change.' : ''}`,
      }
    }
    if (s.seen.length >= 8) return null
    const replica = s.sticky ? 0 : s.turn % 2
    const value = COUNTS[s.at[replica as 0 | 1]] ?? 0
    const before = s.seen.at(-1)
    return {
      state: { ...s, turn: s.turn + 1, seen: [...s.seen, { replica: replica + 1, value }] },
      note:
        before && value > before.value
          ? `Replica ${replica + 1} answers ${value}. The user had already seen ${before.value}: time went backwards. That breaks monotonic reads.`
          : before && value < before.value
            ? `Replica ${replica + 1} answers ${value}, which is newer than what the user saw before.`
            : `Replica ${replica + 1} answers ${value}.`,
    }
  },
  next: () => ({ type: 'read' }),
}

// ---------- 5. A copy with a known delay ----------

export const PERIOD_S = 30
export interface CopyState {
  /** Seconds since the last pull. */
  since: number
  git: number
  copy: number
  gitUp: boolean
}
export interface CopyEvent {
  type: 'merge' | 'time' | 'git'
}
export const GIT_SYNC: Machine<CopyState, CopyEvent> = {
  initial: { since: 0, git: 41, copy: 41, gitUp: true },
  intro: `git-sync copies the DAG repository every ${PERIOD_S} seconds. Merge a change and let time pass.`,
  step(s, e) {
    if (e.type === 'merge') {
      if (!s.gitUp || s.git >= 49) return null
      return {
        state: { ...s, git: s.git + 1 },
        note: `Commit ${s.git + 1} is on the branch. Airflow still runs commit ${s.copy}. It gets the new one in at most ${PERIOD_S - s.since} seconds.`,
      }
    }
    if (e.type === 'git')
      return {
        state: { ...s, gitUp: !s.gitUp },
        note: s.gitUp
          ? `The Git server is down. Airflow does not notice: it goes on with its copy, commit ${s.copy}.`
          : 'The Git server is back. The next pull works again.',
      }
    const since = s.since + 10
    if (since < PERIOD_S)
      return {
        state: { ...s, since },
        note: `10 seconds pass. The next pull is due in ${PERIOD_S - since} seconds.`,
      }
    if (!s.gitUp)
      return {
        state: { ...s, since: 0 },
        note: `The pull fails, because the Git server is down. The copy stays at commit ${s.copy}, and git-sync tries again later.`,
      }
    return {
      state: { ...s, since: 0, copy: s.git },
      note:
        s.copy === s.git
          ? `git-sync pulls and finds nothing new. Copy and branch agree on commit ${s.git}.`
          : `git-sync pulls commit ${s.git}. The copy has caught up with the branch.`,
    }
  },
  next: () => ({ type: 'time' }),
}
