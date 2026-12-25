// Dead tuples, the xmin horizon, VACUUM, autovacuum and freezing, as in PostgreSQL 17. Checked
// against https://www.postgresql.org/docs/17/routine-vacuuming.html and the source, branch
// REL_17_STABLE: vacuumlazy.c, vacuum.c, pruneheap.c, autovacuum.c (relation_needs_vacanalyze)
// and varsup.c (SetTransactionIdLimit).
//
// Simplified on purpose:
// - A page holds 4 row versions here; a real 8 kB page holds many more.
// - Every UPDATE is its own transaction and commits at once.
// - Xids are plain numbers that do not wrap; the wraparound view shows the comparison.
// - The cutoff stays as it was when VACUUM started. No indexes, line pointers or page pruning
//   (lesson 1), and no other tables, so datfrozenxid is this table's relfrozenxid.
import type { Machine } from '../kit/sim'

export type Product = 7 | 9

export interface Tuple {
  product: Product
  qty: number
  xmin: number
  xmax: number | null
  frozen: boolean
}

export interface Report {
  removed: number
  remain: number
  kept: number
  cutoff: number
  age: number
  pagesRemoved: number
}

export interface Question {
  options: readonly string[]
  answer: string
  why: string
  prediction?: string | null
  revealed: boolean
}

export interface VacuumState {
  pages: readonly (readonly (Tuple | null)[])[]
  nextXid: number
  /** No unfrozen xid older than this is left in the table. */
  relfrozenxid: number
  /** Session B's snapshot: the oldest xid it may still need. */
  reader: number | null
  readerDone: boolean
  vacuum: { cutoff: number; auto: boolean } | null
  report: Report | null
  question: Question | null
}

export type VacuumEvent =
  | { type: 'update'; product: Product }
  | { type: 'open' }
  | { type: 'close' }
  /** Starts VACUUM, or finishes the one that runs. */
  | { type: 'vacuum' }
  | { type: 'autovacuum' }
  | { type: 'full' }
  /** Other tables use up many transaction ids. */
  | { type: 'xids' }
  | { type: 'predict'; value: string | null }

export const SLOTS = 4
const MAX_PAGES = 4
/** Example table setting; the default is 50 + 0.2 × rows. */
export const AUTOVACUUM_THRESHOLD = 2
const FREEZE_MIN_AGE = 50_000_000
export const FREEZE_MAX_AGE = 200_000_000
const XID_JUMP = 500_000_000
const WRAP = 2_147_483_647
const STOP_LEFT = 3_000_000
const WARN_LEFT = 40_000_000

export const num = (n: number) => n.toLocaleString('en-US')

export const tuples = (s: VacuumState): Tuple[] =>
  s.pages.flatMap((page) => page.filter((t) => t !== null))

/** Vacuum may remove versions deleted before this xid. */
export const horizon = (s: VacuumState) => s.reader ?? s.nextXid
export const age = (s: VacuumState) => s.nextXid - s.relfrozenxid
export const dead = (s: VacuumState) => tuples(s).filter((t) => t.xmax !== null)
const removable = (t: Tuple, cutoff: number) => t.xmax !== null && t.xmax < cutoff
export const kept = (s: VacuumState) => dead(s).filter((t) => !removable(t, horizon(s)))
export const stopLimit = (s: VacuumState) => s.relfrozenxid + WRAP - STOP_LEFT

export type TupleState = 'live' | 'removable' | 'kept'
export function tupleState(s: VacuumState, t: Tuple): TupleState {
  if (t.xmax === null) return 'live'
  return removable(t, horizon(s)) ? 'removable' : 'kept'
}

/** What session B reads for product 7, whatever committed since. */
export function readerQty(s: VacuumState): number | undefined {
  const snapshot = s.reader
  if (snapshot === null) return undefined
  return tuples(s).find(
    (t) => t.product === 7 && t.xmin < snapshot && (t.xmax === null || t.xmax >= snapshot),
  )?.qty
}

type Step = ReturnType<Machine<VacuumState, VacuumEvent>['step']>
const versions = (n: number) => `${n} dead version${n === 1 ? '' : 's'}`
const pageCount = (n: number) => `${n} page${n === 1 ? '' : 's'}`

const REFUSED =
  'ERROR: database is not accepting commands that assign new transaction IDs. End the old transaction and run VACUUM.'

function update(s: VacuumState, product: Product): Step {
  if (s.nextXid >= stopLimit(s)) return { state: s, note: REFUSED }
  const xid = s.nextXid
  const isCurrent = (t: Tuple | null) => t?.product === product && t.xmax === null
  const at = s.pages.findIndex((p) => p.some(isCurrent))
  const old = s.pages[at]?.find(isCurrent)
  if (!old) return null
  const hasRoom = (p: VacuumState['pages'][number] | undefined) => p?.includes(null) ?? false
  // The same page first, then any page the free space map knows, then a new one.
  const room = hasRoom(s.pages[at]) ? at : s.pages.findIndex(hasRoom)
  const target = room === -1 ? s.pages.length : room
  if (target >= MAX_PAGES) return null
  const pages = s.pages.map((p) => p.map((t) => (t === old ? { ...old, xmax: xid } : t)))
  const page = pages[target] ?? (pages[target] = Array.from({ length: SLOTS }, () => null))
  page[page.indexOf(null)] = { product, qty: old.qty - 1, xmin: xid, xmax: null, frozen: false }
  return {
    state: { ...s, pages, nextXid: xid + 1 },
    note:
      `T${num(xid)} updates product ${product} and commits. The old version gets xmax ${num(xid)} and is dead. ` +
      (target === s.pages.length
        ? `No page has free space, so the file grows by page ${target}.`
        : `The new version uses free space on page ${target}.`),
  }
}

function start(s: VacuumState, auto: boolean, lead: string): Step {
  const cutoff = horizon(s)
  const all = dead(s).length
  const held = kept(s).length
  const go = all - held
  return {
    state: {
      ...s,
      vacuum: { cutoff, auto },
      question:
        held > 0 && s.question === null
          ? {
              options: [...new Set([all, go, 0])].map((n) => `${n} of ${all}`),
              answer: `${go} of ${all}`,
              why: `Only versions with an xmax before the cutoff ${num(cutoff)} can go. Session B's snapshot is that old, so vacuum keeps the rest.`,
              revealed: false,
            }
          : s.question,
    },
    note: `${lead} It first computes its removable cutoff: xid ${num(cutoff)}, ${
      s.reader === null
        ? 'the next xid, because no snapshot is open.'
        : 'the oldest xid that session B’s snapshot may still need.'
    }`,
  }
}

/** Removes what the cutoff allows, freezes old pages, and cuts empty pages off the end. */
function finish(s: VacuumState, cutoff: number): Step {
  let frozen = 0
  // vacuum_get_cutoffs: age counts from the next xid, but never past the horizon.
  const freezeLimit = Math.min(cutoff, s.nextXid - FREEZE_MIN_AGE)
  const pages = s.pages.map((page) => {
    const left = page.map((t) => (t && removable(t, cutoff) ? null : t))
    // One xid past the freeze limit makes vacuum freeze everything it can on the page.
    if (!left.some((t) => t && !t.frozen && t.xmin < freezeLimit)) return left
    return left.map((t) => {
      if (!t || t.frozen || t.xmin >= cutoff) return t
      frozen++
      return { ...t, frozen: true }
    })
  })
  while (pages.length > 1 && pages.at(-1)?.every((t) => t === null)) pages.pop()
  const cut = s.pages.length - pages.length
  const swept = { ...s, pages }
  const left = dead(swept).length
  const removed = dead(s).length - left
  const unfrozen = tuples(swept).flatMap((t) => [
    ...(t.frozen ? [] : [t.xmin]),
    ...(t.xmax === null ? [] : [t.xmax]),
  ])
  const state: VacuumState = {
    ...swept,
    vacuum: null,
    relfrozenxid: Math.max(s.relfrozenxid, Math.min(cutoff, ...unfrozen)),
    report: {
      removed,
      remain: tuples(swept).length,
      kept: left,
      cutoff,
      age: s.nextXid - cutoff,
      pagesRemoved: cut,
    },
    // Not answered: ask again at the next vacuum, about the versions it finds then.
    question: s.question?.prediction === undefined ? null : { ...s.question, revealed: true },
  }
  const notes = [
    `VACUUM removed ${versions(removed)}${removed > 0 ? ' and left free space for new ones' : ''}.`,
  ]
  if (left > 0) notes.push(`It kept ${left}, because they are not older than the cutoff.`)
  if (frozen > 0) notes.push(`It froze ${frozen} old row${frozen === 1 ? '' : 's'}.`)
  if (cut > 0) notes.push('Only empty pages at the end of the file were cut off.')
  else if (removed > 0) notes.push('The file keeps its size.')
  if (age(s) > FREEZE_MAX_AGE) {
    notes.push(`age(relfrozenxid) is now ${num(age(state))}.`)
    if (age(state) > FREEZE_MAX_AGE) notes.push('The horizon does not let it go lower.')
  }
  return { state, note: notes.join(' ') }
}

function autovacuum(s: VacuumState): Step {
  if (s.vacuum) return null
  const n = dead(s).length
  if (age(s) > FREEZE_MAX_AGE)
    return start(
      s,
      true,
      `age(relfrozenxid) is ${num(age(s))}, over autovacuum_freeze_max_age, so autovacuum must run, however few rows are dead.`,
    )
  if (n > AUTOVACUUM_THRESHOLD)
    return start(
      s,
      true,
      `Autovacuum wakes up and runs: ${versions(n)} is over the threshold of ${AUTOVACUUM_THRESHOLD}.`,
    )
  return {
    state: s,
    note: `Autovacuum wakes up, sees ${versions(n)} and skips the table: the threshold is ${AUTOVACUUM_THRESHOLD}.`,
  }
}

function full(s: VacuumState): Step {
  if (s.vacuum) return null
  if (s.nextXid >= stopLimit(s)) return { state: s, note: REFUSED }
  const rows = tuples(s).filter((t) => !removable(t, horizon(s)))
  const pages: (Tuple | null)[][] = []
  for (let i = 0; i < rows.length; i += SLOTS)
    pages.push(Array.from({ length: SLOTS }, (_, k) => rows[i + k] ?? null))
  return {
    state: { ...s, pages, nextXid: s.nextXid + 1 },
    note: `VACUUM FULL copies the ${rows.length} versions still needed into a new file and drops the old one: ${pageCount(s.pages.length)} before, ${pages.length} after. Nobody can read or write the table while it runs.`,
  }
}

function xids(s: VacuumState): Step {
  const stop = stopLimit(s)
  if (s.nextXid >= stop) return null
  const state = { ...s, nextXid: Math.min(s.nextXid + XID_JUMP, stop) }
  const left = s.relfrozenxid + WRAP - state.nextXid
  return {
    state,
    note:
      state.nextXid === stop
        ? 'Only 3 million xids are left before wraparound. PostgreSQL now refuses every command that needs a new xid; reads and VACUUM still work.'
        : `Other tables used 500 million xids. age(relfrozenxid) is ${num(age(state))}` +
          (left < WARN_LEFT
            ? ', and the log warns about wraparound.'
            : ', past the 200 million limit.'),
  }
}

const row = (product: Product, qty: number): Tuple => ({
  product,
  qty,
  xmin: 790,
  xmax: null,
  frozen: false,
})

export const machine: Machine<VacuumState, VacuumEvent> = {
  initial: {
    pages: [[row(7, 10), row(9, 20), null, null]],
    nextXid: 801,
    relfrozenxid: 790,
    reader: null,
    readerDone: false,
    vacuum: null,
    report: null,
    question: null,
  },
  intro:
    'The inventory table has one page and two rows. Press Forward, or act yourself: open the old transaction when you like and see what VACUUM can still remove.',

  step(s, e) {
    switch (e.type) {
      case 'update':
        return update(s, e.product)
      case 'open':
        if (s.reader !== null) return null
        return {
          state: { ...s, reader: s.nextXid },
          note: `Session B begins a Repeatable Read transaction, reads, and goes idle. Its snapshot may need every version that was live at xid ${num(s.nextXid)}, so the horizon stops there.`,
        }
      case 'close':
        if (s.reader === null) return null
        return {
          state: { ...s, reader: null, readerDone: true },
          note: `Session B ends and its snapshot is gone. The horizon jumps to ${num(s.nextXid)}. No space is freed yet: that takes the next vacuum.`,
        }
      case 'vacuum':
        return s.vacuum ? finish(s, s.vacuum.cutoff) : start(s, false, 'VACUUM starts.')
      case 'autovacuum':
        return autovacuum(s)
      case 'full':
        return full(s)
      case 'xids':
        return xids(s)
      case 'predict':
        if (!s.vacuum || !s.question || s.question.prediction !== undefined) return null
        return {
          state: { ...s, question: { ...s.question, prediction: e.value } },
          note: 'Now let the vacuum finish.',
        }
    }
  },

  next(s) {
    if (s.vacuum) {
      const asking = s.question !== null && s.question.prediction === undefined
      return asking ? null : { type: 'vacuum' }
    }
    const n = dead(s).length
    const sell: VacuumEvent = { type: 'update', product: n === 2 ? 9 : 7 }
    // Much later: only freezing is left to show.
    if (age(s) > FREEZE_MAX_AGE) return { type: s.reader === null ? 'autovacuum' : 'close' }
    if (s.nextXid > FREEZE_MAX_AGE) return null
    if (s.reader !== null) {
      if ((s.report?.kept ?? 0) > 0) return n < 4 ? sell : { type: 'close' }
      return n > AUTOVACUUM_THRESHOLD ? { type: 'autovacuum' } : sell
    }
    if (s.readerDone) return { type: n > 0 ? 'vacuum' : 'xids' }
    if (n === 0) return sell
    return { type: s.report ? 'open' : 'vacuum' }
  },
}

/** VACUUM (VERBOSE) output, shortened to the lines this lesson is about. */
export function verbose(r: Report): string[] {
  return [
    `pages: ${r.pagesRemoved} removed`,
    `tuples: ${r.removed} removed, ${r.remain} remain,`,
    `  ${r.kept} are dead but not yet`,
    '  removable',
    `removable cutoff: ${r.cutoff},`,
    `  which was ${r.age} XIDs old`,
  ]
}

export const CODE = [
  '-- session B',
  'BEGIN ISOLATION LEVEL',
  '  REPEATABLE READ;',
  'SELECT qty FROM inventory;',
  'COMMIT;  -- hours later',
  '-- session A, many times',
  'UPDATE inventory SET qty = qty - 1',
  '  WHERE product_id = 7;',
  '-- you, or autovacuum',
  'VACUUM (VERBOSE) inventory;',
] as const

export function currentLines(e: VacuumEvent | null): number[] {
  switch (e?.type) {
    case 'open':
      return [1, 2, 3]
    case 'close':
      return [4]
    case 'update':
      return [6, 7]
    case 'vacuum':
    case 'autovacuum':
    case 'predict':
      return [9]
    default:
      return []
  }
}
