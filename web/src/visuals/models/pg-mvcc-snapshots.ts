// Row versions, snapshots and isolation levels, as in PostgreSQL 17. Checked against
// https://www.postgresql.org/docs/17/transaction-iso.html, .../functions-info.html
// (pg_current_snapshot) and the source, branch REL_17_STABLE: procarray.c (GetSnapshotData),
// heapam_visibility.c (HeapTupleSatisfiesMVCC), heapam.c (heap_update), nodeModifyTable.c
// (EvalPlanQual after a concurrent update) and predicate.c (serialization failures).
//
// Simplified on purpose:
// - Changes made earlier in the same transaction are always visible (no command ids).
// - No subtransactions, hint bits, multixacts or vacuum.
// - Serializable detects the one pattern this lesson teaches: two transactions that each read
//   what the other one writes. Real SSI also catches longer cycles, and may report earlier.
import type { Machine } from '../kit/sim'

export type Name = 'A' | 'B'
export type Isolation = 'read-committed' | 'repeatable-read' | 'serializable'
/** What the two sessions do: sell one unit in SQL or in app code, or feature one more product. */
export type Scenario = 'sql' | 'app' | 'featured'

export interface Snapshot {
  xmin: number
  /** One past the highest completed xid: from here on, nothing had finished. */
  xmax: number
  /** Xids between xmin and xmax that were still running. */
  running: readonly number[]
}

export interface Version {
  id: number
  /** Product 7 in inventory, or a product in the table featured. */
  product: number
  qty: number
  xmin: number
  xmax: number | null
  /** xmax only locked the row (SELECT … FOR UPDATE). */
  lockOnly?: boolean
}

export interface Session {
  iso: Isolation
  status: 'idle' | 'open' | 'waiting' | 'failed'
  xid: number | null
  snapshot: Snapshot | null
  /** What the app keeps from its last SELECT: a quantity, or a count. */
  read: number | null
  reads: number
  wrote: boolean
  /** The version it waits for, and what it wants to do with it. */
  wants: { id: number; action: 'update' | 'lock' } | null
  /** Committed its own sale or insert, or found that there is nothing to do. */
  done: boolean
}

export interface Question {
  text: string
  event: MvccEvent
  options: readonly string[]
  answer: string
  why: string
  prediction?: string | null
  revealed: boolean
}

export interface MvccState {
  scenario: Scenario
  versions: readonly Version[]
  xacts: Readonly<Record<number, 'running' | 'committed' | 'aborted'>>
  nextXid: number
  sessions: Record<Name, Session>
  /** The session that ran the last statement; its snapshot is the one to look at. */
  viewer: Name
  others: number
  question: Question | null
}

export type MvccEvent =
  | { type: 'select'; by: Name }
  | { type: 'lock'; by: Name }
  | { type: 'write'; by: Name }
  | { type: 'delete'; by: Name }
  | { type: 'commit'; by: Name }
  | { type: 'rollback'; by: Name }
  /** Another session runs a one-statement transaction elsewhere, or sells one unit. */
  | { type: 'other'; sells: boolean }
  | { type: 'predict'; value: string | null }

export const LIMIT = 2
const MAX_VERSIONS = 7
const OLD_XID = 700
const other = (n: Name): Name => (n === 'A' ? 'B' : 'A')

/** The reader's own xid holds back xmin, but is not listed as running. */
export function takeSnapshot(s: MvccState, own: number | null = null): Snapshot {
  const xids = Object.keys(s.xacts).map(Number)
  const xmax = Math.max(...xids.filter((xid) => s.xacts[xid] !== 'running')) + 1
  const active = xids.filter((xid) => s.xacts[xid] === 'running')
  return {
    xmin: Math.min(xmax, ...active),
    xmax,
    running: active.filter((xid) => xid < xmax && xid !== own),
  }
}

/** As pg_current_snapshot() prints it. */
export const snapshotText = (s: Snapshot) => `${s.xmin}:${s.xmax}:${s.running.join(',')}`

/** Did this transaction count as finished when the snapshot was taken? */
const seesXid = (snap: Snapshot, xid: number) => xid < snap.xmax && !snap.running.includes(xid)

export interface Verdict {
  visible: boolean
  why: string
}

export function judge(
  v: Version,
  snap: Snapshot,
  xacts: MvccState['xacts'],
  own: number | null,
): Verdict {
  const unseen = (xid: number) =>
    snap.running.includes(xid)
      ? `${xid} is in the running list`
      : `${xid} is not below ${snap.xmax}`
  if (v.xmin !== own) {
    if (!seesXid(snap, v.xmin)) return { visible: false, why: `xmin ${unseen(v.xmin)}` }
    if (xacts[v.xmin] === 'aborted') return { visible: false, why: `xmin ${v.xmin} rolled back` }
  }
  const made = v.xmin === own ? `xmin ${v.xmin} is its own` : `xmin ${v.xmin} had committed`
  if (v.xmax === null) return { visible: true, why: `${made}, no xmax` }
  if (v.lockOnly) return { visible: true, why: `${made}, xmax ${v.xmax} only locks the row` }
  if (v.xmax === own) return { visible: false, why: `it replaced this version itself` }
  if (!seesXid(snap, v.xmax)) return { visible: true, why: `${made}, xmax ${unseen(v.xmax)}` }
  if (xacts[v.xmax] === 'aborted')
    return { visible: true, why: `${made}, xmax ${v.xmax} rolled back` }
  return { visible: false, why: `xmax ${v.xmax} had committed` }
}

const visibleTo = (s: MvccState, n: Name, snap: Snapshot) =>
  s.versions.filter((v) => judge(v, snap, s.xacts, s.sessions[n].xid).visible)

/** The rows as anyone would read them if every open transaction rolled back. */
export function committedRows(s: MvccState): Version[] {
  return s.versions.filter(
    (v) =>
      s.xacts[v.xmin] === 'committed' &&
      (v.xmax === null || v.lockOnly || s.xacts[v.xmax] !== 'committed'),
  )
}

/** Committed sales: each one left its own version of product 7. */
export const unitsSold = (s: MvccState): number =>
  s.versions.filter((v) => v.xmin !== OLD_XID && s.xacts[v.xmin] === 'committed').length

type Step = ReturnType<Machine<MvccState, MvccEvent>['step']>

const set = (s: MvccState, n: Name, change: Partial<Session>): MvccState => ({
  ...s,
  viewer: n,
  sessions: { ...s.sessions, [n]: { ...s.sessions[n], ...change } },
})

/** Read Committed looks again for every statement; the other levels keep their first snapshot. */
function snapshotFor(s: MvccState, n: Name): { snap: Snapshot; fresh: boolean } {
  const { iso, snapshot, status, xid } = s.sessions[n]
  if (status === 'open' && snapshot && iso !== 'read-committed')
    return { snap: snapshot, fresh: false }
  return { snap: takeSnapshot(s, xid), fresh: true }
}

function fail(s: MvccState, n: Name, reason: string): NonNullable<Step> {
  const { xid } = s.sessions[n]
  return {
    state: {
      ...set(s, n, { status: 'failed', wants: null }),
      xacts: xid === null ? s.xacts : { ...s.xacts, [xid]: 'aborted' },
    },
    note: `${reason} Session ${n} must roll back and run its whole transaction again.`,
  }
}

const CONCURRENT =
  'ERROR 40001: could not serialize access due to concurrent update. The row changed after the snapshot.'
const DEPENDENCIES =
  'ERROR 40001: could not serialize access due to read/write dependencies among transactions.'

/** Both ran at Serializable, overlapped, and each inserted what the other had counted. */
function skewed(s: MvccState, n: Name): boolean {
  const [me, peer] = [s.sessions[n], s.sessions[other(n)]]
  if (s.scenario !== 'featured' || me.iso !== 'serializable' || !me.wrote) return false
  const snap = me.snapshot
  const missed = s.versions.some(
    (v) => s.xacts[v.xmin] === 'committed' && snap !== null && !seesXid(snap, v.xmin),
  )
  return missed && peer.done
}

function select(s: MvccState, n: Name): Step {
  const me = s.sessions[n]
  if (me.status === 'waiting' || me.status === 'failed') return null
  const { snap, fresh } = snapshotFor(s, n)
  const seen = visibleTo(s, n, snap)
  const read = s.scenario === 'featured' ? seen.length : (seen[0]?.qty ?? 0)
  const state = set(s, n, { status: 'open', snapshot: snap, read, reads: me.reads + 1 })
  const result =
    s.scenario === 'featured' ? `count = ${read}` : seen.length > 0 ? `qty = ${read}` : 'no row'
  const list = snap.running.length > 0 ? `, with ${snap.running.join(', ')} still running` : ''
  return {
    state,
    note: `Session ${n} ${fresh ? 'takes a snapshot' : 'keeps its first snapshot'} ${snapshotText(snap)}. Everything below ${snap.xmax} had finished${list}. It reads ${result}.`,
  }
}

/** Gives the session a transaction id on its first write. */
function withXid(s: MvccState, n: Name): { s: MvccState; xid: number } {
  const own = s.sessions[n].xid
  if (own !== null) return { s, xid: own }
  const xid = s.nextXid
  return {
    s: {
      ...set(s, n, { xid }),
      nextXid: xid + 1,
      xacts: { ...s.xacts, [xid]: 'running' },
    },
    xid,
  }
}

function apply(
  before: MvccState,
  n: Name,
  v: Version,
  action: 'update' | 'lock',
  lead: string,
): NonNullable<Step> {
  const { s, xid } = withXid(before, n)
  const me = s.sessions[n]
  if (action === 'lock')
    return {
      state: {
        ...set(s, n, { status: 'open', wants: null, read: v.qty, reads: me.reads + 1 }),
        versions: s.versions.map((x) => (x.id === v.id ? { ...x, xmax: xid, lockOnly: true } : x)),
      },
      note: `${lead}Session ${n} (T${xid}) locks the newest version and reads qty = ${v.qty}. Other writers of this row now wait.`,
    }
  const qty = (s.scenario === 'app' ? (me.read ?? v.qty) : v.qty) - 1
  const id = Math.max(...s.versions.map((x) => x.id)) + 1
  return {
    state: {
      ...set(s, n, { status: 'open', wants: null, wrote: true }),
      versions: [
        ...s.versions.map((x) => (x.id === v.id ? { ...x, xmax: xid, lockOnly: false } : x)),
        { id, product: v.product, qty, xmin: xid, xmax: null },
      ],
    },
    note:
      `${lead}Session ${n} (T${xid}) writes v${id} with qty = ${qty} and sets xmax ${xid} on v${v.id}. ` +
      (s.scenario === 'app'
        ? `The number comes from the app, which read ${me.read ?? v.qty}.`
        : `The database computed ${v.qty} − 1 from v${v.id}.`),
  }
}

/** UPDATE or SELECT … FOR UPDATE on product 7; `waited` when it goes on after a wait. */
function change(s: MvccState, n: Name, action: 'update' | 'lock', waited = ''): Step {
  const { snapshot } = s.sessions[n]
  // A statement that waited keeps the snapshot it started with, then follows the row.
  const snap = waited !== '' && snapshot ? snapshot : snapshotFor(s, n).snap
  const ready = withXid(set(s, n, { status: 'open', snapshot: snap }), n).s
  const me = ready.sessions[n]
  let v = visibleTo(ready, n, snap)[0]
  if (!v) return null
  let lead = waited
  // Follow the chain of newer versions, as far as they are committed.
  while (v.xmax !== null && v.xmax !== me.xid) {
    const state = s.xacts[v.xmax]
    if (state === 'running')
      return {
        state: set(ready, n, { status: 'waiting', wants: { id: v.id, action } }),
        note: `Session ${n} wants to change v${v.id}, but T${v.xmax} has not finished with it. Session ${n} waits.`,
      }
    if (state === 'aborted' || v.lockOnly) break
    if (me.iso !== 'read-committed') return fail(ready, n, `${waited}${CONCURRENT}`)
    const from: Version = v
    const newer = s.versions.find((x) => x.product === from.product && x.xmin === from.xmax)
    if (!newer) return null
    v = newer
    lead = `${waited}At Read Committed it moves on to the newest version, v${v.id}. `
  }
  return apply(ready, n, v, action, lead)
}

function insertFeatured(s: MvccState, n: Name): Step {
  const me = s.sessions[n]
  if (me.wrote || me.read === null || me.read >= LIMIT) return null
  const { snap } = snapshotFor(s, n)
  const started = withXid(set(s, n, { status: 'open', snapshot: snap }), n)
  const product = n === 'A' ? 11 : 12
  const id = Math.max(...s.versions.map((x) => x.id)) + 1
  const state = {
    ...set(started.s, n, { wrote: true }),
    versions: [...s.versions, { id, product, qty: 1, xmin: started.xid, xmax: null }],
  }
  if (skewed(state, n)) return fail(state, n, DEPENDENCIES)
  return {
    state,
    note: `Session ${n} (T${started.xid}) counted ${me.read}, which is below ${LIMIT}, so it features product ${product}. It writes a new row, so nobody has to wait.`,
  }
}

function remove(s: MvccState, n: Name): Step {
  const me = s.sessions[n]
  if (me.status === 'waiting' || me.status === 'failed') return null
  const { snap } = snapshotFor(s, n)
  const v = visibleTo(s, n, snap)[0]
  if (!v || (v.xmax !== null && s.xacts[v.xmax] === 'running')) return null
  const started = withXid(set(s, n, { status: 'open', snapshot: snap, wrote: true }), n)
  return {
    state: {
      ...started.s,
      versions: s.versions.map((x) => (x.id === v.id ? { ...x, xmax: started.xid } : x)),
    },
    note: `T${started.xid} deletes the row. It only writes xmax ${started.xid} on v${v.id}. No new version, and nothing is erased.`,
  }
}

/** Commit or rollback, and then whoever waited for this transaction goes on. */
function end(s: MvccState, n: Name, how: 'committed' | 'aborted'): Step {
  const me = s.sessions[n]
  if (how === 'committed' ? me.status !== 'open' : me.status === 'idle') return null
  if (how === 'committed' && skewed(s, n)) return fail(s, n, DEPENDENCIES)
  // The app counted enough products and decided to insert nothing.
  const full = s.scenario === 'featured' && (me.read ?? 0) >= LIMIT
  const closed: MvccState = {
    ...set(s, n, {
      status: 'idle',
      xid: null,
      snapshot: null,
      read: null,
      reads: 0,
      wrote: false,
      wants: null,
      done: me.done || (how === 'committed' && (me.wrote || full)),
    }),
    xacts: me.xid === null ? s.xacts : { ...s.xacts, [me.xid]: how },
  }
  const verb = how === 'committed' ? 'commits' : 'rolls back'
  const note =
    me.xid === null
      ? `Session ${n} ${verb}. It wrote nothing, so it never needed a transaction id.`
      : how === 'committed'
        ? `T${me.xid} commits. No row version is touched: only its status changes, and later snapshots will see its work.`
        : `T${me.xid} rolls back. Its versions stay on the page, but no snapshot will ever see them.`
  const peer = closed.sessions[other(n)]
  if (peer.status !== 'waiting' || !peer.wants) return { state: closed, note }
  const { action } = peer.wants
  const next = set(closed, other(n), { status: 'open', wants: null })
  return change(next, other(n), action, `${note} `) ?? { state: next, note }
}

function base(s: MvccState, e: MvccEvent): Step {
  switch (e.type) {
    case 'select':
      return select(s, e.by)
    case 'write':
    case 'lock': {
      const { status } = s.sessions[e.by]
      if (status === 'waiting' || status === 'failed') return null
      if (s.versions.length >= MAX_VERSIONS || s.sessions[e.by].wrote) return null
      if (s.scenario === 'app' && e.type === 'write' && s.sessions[e.by].read === null) return null
      if (s.scenario === 'featured') return e.type === 'write' ? insertFeatured(s, e.by) : null
      return change(s, e.by, e.type === 'write' ? 'update' : 'lock')
    }
    case 'delete':
      return remove(s, e.by)
    case 'commit':
      return end(s, e.by, 'committed')
    case 'rollback':
      return end(s, e.by, 'aborted')
    case 'other': {
      const xid = s.nextXid
      const state = {
        ...s,
        nextXid: xid + 1,
        others: s.others + 1,
        xacts: { ...s.xacts, [xid]: 'committed' as const },
      }
      if (!e.sells)
        return {
          state,
          note: `T${xid} inserts an order in another session and commits. It is now the highest finished xid, so the next snapshot has xmax ${xid + 1}.`,
        }
      const v = committedRows(s)[0]
      if (
        !v ||
        s.versions.length >= MAX_VERSIONS ||
        (v.xmax !== null && s.xacts[v.xmax] === 'running')
      )
        return null
      const id = s.versions.length + 1
      return {
        state: {
          ...state,
          versions: [
            ...s.versions.map((x) => (x.id === v.id ? { ...x, xmax: xid, lockOnly: false } : x)),
            { id, product: 7, qty: v.qty - 1, xmin: xid, xmax: null },
          ],
        },
        note: `T${xid} sells one unit and commits: v${id} with qty = ${v.qty - 1}. Both readers still hold their old answer until they run SELECT again.`,
      }
    }
    case 'predict':
      if (!s.question || s.question.prediction !== undefined || s.question.revealed) return null
      return {
        state: { ...s, question: { ...s.question, prediction: e.value } },
        note: 'Now run the next statement.',
      }
  }
}

/** What the deciding statement led to, in the words of the prediction's options. */
function outcome(s: MvccState, by: Name, kind: 'read' | 'write' | 'commit'): string {
  if (s.sessions[by].status === 'failed') return `Session ${by} gets an error`
  if (kind === 'read') return `qty = ${s.sessions[by].read}`
  if (kind === 'write') return `qty = ${s.versions.at(-1)?.qty}`
  return `${committedRows(s).length} featured products`
}

/** Asks once per scenario, right before the statement that shows the point of it. */
function ask(s: MvccState): Question | null {
  const [a, b] = [s.sessions.A, s.sessions.B]
  const bSoldOne = b.done && b.status === 'idle' && unitsSold(s) === 1
  let about: Pick<Question, 'text' | 'event' | 'options' | 'why'> & {
    kind: 'read' | 'write' | 'commit'
  }
  if (s.scenario === 'sql') {
    if (!(bSoldOne && a.status === 'open' && a.read === 10 && !a.wrote)) return null
    about = {
      kind: 'read',
      text: 'B has committed. Session A runs its SELECT again. What does it read?',
      event: { type: 'select', by: 'A' },
      options: ['qty = 10', 'qty = 9'],
      why:
        a.iso === 'read-committed'
          ? 'Read Committed takes a new snapshot for each statement, and B had committed by then.'
          : 'The transaction keeps its first snapshot, and B had not committed at that moment.',
    }
  } else if (s.scenario === 'app') {
    if (!(bSoldOne && a.status === 'open' && a.read === 10 && !a.wrote)) return null
    about = {
      kind: 'write',
      text: 'both sessions read 10, and B has sold one unit. Session A now writes 10 − 1. What happens?',
      event: { type: 'write', by: 'A' },
      options: ['qty = 9', 'qty = 8', 'Session A gets an error'],
      why:
        a.iso === 'read-committed'
          ? 'Two units are sold, but qty went down by one: a lost update. The app wrote a number from an old read.'
          : 'The row changed after A’s snapshot, so PostgreSQL refuses to overwrite it. A retry reads 9 first.',
    }
  } else {
    if (!(a.done && b.status === 'open' && b.wrote)) return null
    about = {
      kind: 'commit',
      text: `the rule is at most ${LIMIT} featured products. A has committed its insert, and B now commits too. What happens?`,
      event: { type: 'commit', by: 'B' },
      options: ['2 featured products', '3 featured products', 'Session B gets an error'],
      why:
        b.iso === 'serializable'
          ? 'Neither transaction saw the other one’s insert when it counted. Serializable notices this and stops the second.'
          : 'Each transaction counted 1, because the other one’s insert had not committed yet. They wrote different rows, so nothing clashed: write skew.',
    }
  }
  const out = base(s, about.event)
  if (!out) return null
  const { kind, ...q } = about
  return { ...q, answer: outcome(out.state, kind === 'commit' ? 'B' : 'A', kind), revealed: false }
}

const same = (a: MvccEvent, b: MvccEvent) => JSON.stringify(a) === JSON.stringify(b)

const fresh = (iso: Isolation): Session => ({
  iso,
  status: 'idle',
  xid: null,
  snapshot: null,
  read: null,
  reads: 0,
  wrote: false,
  wants: null,
  done: false,
})

const INTRO: Record<Scenario, string> = {
  sql: 'Two sessions each sell one unit of product 7. SQL computes qty − 1. Press Forward, or run the statements in any order you like.',
  app: 'Two sessions each sell one unit, but the app reads qty first and writes back a plain number. Press Forward, or choose your own order.',
  featured:
    'A merchant may have at most 2 featured products and has 1. Two sessions each count, then add one. Press Forward, or choose your own order.',
}

export function mvcc(
  scenario: Scenario,
  iso: Isolation | Record<Name, Isolation>,
): Machine<MvccState, MvccEvent> {
  const levels = typeof iso === 'string' ? { A: iso, B: iso } : iso
  const machine: Machine<MvccState, MvccEvent> = {
    initial: {
      scenario,
      versions: [
        { id: 1, product: scenario === 'featured' ? 10 : 7, qty: 10, xmin: OLD_XID, xmax: null },
      ],
      xacts: { [OLD_XID]: 'committed', 800: 'committed' },
      nextXid: 801,
      sessions: { A: fresh(levels.A), B: fresh(levels.B) },
      viewer: 'A',
      others: 0,
      question: null,
    },
    intro: INTRO[scenario],

    step(s, e) {
      const out = base(s, e)
      if (!out || e.type === 'predict') return out
      let { question } = out.state
      if (question && !question.revealed)
        question =
          same(question.event, e) && question.prediction !== undefined
            ? { ...question, revealed: true }
            : null
      else if (!question) question = ask(out.state)
      return { ...out, state: { ...out.state, question } }
    },

    next(s) {
      const event = plan(s)
      // The page may be full after many rollbacks.
      return event && machine.step(s, event) ? event : null
    },
  }

  function plan(s: MvccState): MvccEvent | null {
    const { A: a, B: b } = s.sessions
    const q = s.question
    if (q && !q.revealed) return q.prediction === undefined ? null : q.event
    for (const n of ['A', 'B'] as const)
      if (s.sessions[n].status === 'failed') return { type: 'rollback', by: n }
    if (a.status === 'waiting') return { type: 'commit', by: 'B' }
    if (b.status === 'waiting') return { type: 'commit', by: 'A' }
    const finishing = (n: Name): MvccEvent | null => {
      const me = s.sessions[n]
      if (me.wrote) return { type: 'commit', by: n }
      if (me.done) return me.status === 'open' ? { type: 'commit', by: n } : null
      if (me.read === null) return { type: 'select', by: n }
      if (scenario === 'featured' && me.read >= LIMIT)
        return me.status === 'open' ? { type: 'commit', by: n } : null
      return { type: 'write', by: n }
    }
    if (scenario === 'featured') {
      // Both count before either inserts, and both insert before either commits.
      if (a.read === null && !a.done) return { type: 'select', by: 'A' }
      if (b.read === null && !b.done && !a.done) return { type: 'select', by: 'B' }
      if (!a.wrote && !a.done && (a.read ?? 0) < LIMIT) return { type: 'write', by: 'A' }
      if (b.read !== null && !b.wrote && b.read < LIMIT && !b.done)
        return { type: 'write', by: 'B' }
      return finishing('A') ?? finishing('B')
    }
    if (a.read === null && !a.done) return { type: 'select', by: 'A' }
    if (scenario === 'app' && b.read === null && !b.done) return { type: 'select', by: 'B' }
    if (!b.wrote && !b.done) return { type: 'write', by: 'B' }
    if (scenario === 'sql' && s.others === 0) return { type: 'other', sells: false }
    if (scenario === 'sql' && b.wrote && a.reads === 1) return { type: 'select', by: 'A' }
    return finishing('B') ?? finishing('A')
  }

  return machine
}

const LEVEL: Record<Isolation, string> = {
  'read-committed': 'READ COMMITTED',
  'repeatable-read': 'REPEATABLE READ',
  serializable: 'SERIALIZABLE',
}

/** What each session runs. Lines 0-1 begin, 2 SELECT, 3-5 the write, 6 COMMIT. */
export function code(scenario: Scenario, iso: Isolation): string[] {
  const head = ['BEGIN ISOLATION LEVEL', `  ${LEVEL[iso]};`]
  if (scenario === 'featured')
    return [
      ...head,
      'SELECT count(*) FROM featured;',
      '-- app: only if count < 2',
      'INSERT INTO featured',
      '  VALUES (:product);',
      'COMMIT;',
    ]
  return [
    ...head,
    'SELECT qty FROM inventory …;',
    'UPDATE inventory',
    scenario === 'sql' ? '  SET qty = qty - 1' : '  SET qty = :read - 1  -- from app',
    '  WHERE product_id = 7;',
    'COMMIT;',
  ]
}

export function currentLines(e: MvccEvent | null): number[] {
  switch (e?.type) {
    case 'select':
      return [2]
    case 'write':
      return [3, 4, 5]
    case 'commit':
      return [6]
    default:
      return []
  }
}
