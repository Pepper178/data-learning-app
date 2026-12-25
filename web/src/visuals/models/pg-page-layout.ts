// Heap pages with line pointers, row versions, HOT updates, page pruning and vacuum, as in
// PostgreSQL 17. Checked against https://www.postgresql.org/docs/17/storage-page-layout.html,
// .../storage-hot.html and the source, branch REL_17_STABLE: heapam.c (heap_update), hio.c
// (RelationGetBufferForTuple), pruneheap.c (heap_page_prune_opt) and access/heap/README.HOT.
//
// Simplified on purpose:
// - Every row version takes 1,200 bytes, so that a page fills up quickly.
// - Each statement is its own transaction and commits; no old snapshot is open (lesson 4).
// - Unused line pointers at the end of a page are kept, not cut off.
import type { Machine } from '../kit/sim'

export const PAGE_BYTES = 8192
export const HEADER_BYTES = 24
export const POINTER_BYTES = 4
export const TUPLE_BYTES = 1200

export type Fillfactor = 100 | 70 | 50

export interface Address {
  page: number
  lp: number
}

export type Item =
  | {
      kind: 'normal'
      product: number
      qty: number
      xmin: number
      xmax: number | null
      /** Reached only through an older version on the same page; no index points here. */
      heapOnly: boolean
      /** ctid in the old version: where the next one is. */
      next: Address | null
    }
  /** Leads to another line pointer on the page. */
  | { kind: 'redirect'; to: number }
  /** The version is gone; index entries may still point here. */
  | { kind: 'dead' }
  | { kind: 'unused' }

export interface HeapPage {
  items: readonly Item[]
  /** An update found no room here, so the next reader should prune the page. */
  full: boolean
}

export interface IndexEntry {
  key: number
  at: Address
}

export interface Question {
  answer: string
  why: string
  prediction?: string | null
  revealed: boolean
}

export interface HeapState {
  fillfactor: Fillfactor
  pages: readonly HeapPage[]
  /** The index on product_id, and the one on qty if it exists. */
  byProduct: readonly IndexEntry[]
  byQty: readonly IndexEntry[] | null
  nextXid: number
  nextProduct: number
  updates: number
  hot: number
  /** Line pointers the last SELECT followed. */
  path: readonly Address[]
  lookups: number
  done: { deleted: boolean; vacuumed: boolean; inserted: boolean }
  question: Question | null
}

export type HeapEvent =
  | { type: 'select'; product: number }
  | { type: 'update'; product: number }
  | { type: 'delete'; product: number }
  | { type: 'insert' }
  | { type: 'vacuum' }
  | { type: 'qty-index' }
  | { type: 'predict'; value: string | null }

const MAX_PAGES = 3
export const WHERE = [
  'Page 0, no index entry',
  'Page 0, with new index entries',
  'Page 1, with new index entries',
] as const

export const num = (n: number) => n.toLocaleString('en-US')
export const ctid = (a: Address) => `(${a.page},${a.lp})`
const same = (a: Address, b: Address) => a.page === b.page && a.lp === b.lp

export function freeBytes(p: HeapPage): number {
  const versions = p.items.filter((i) => i.kind === 'normal').length
  return PAGE_BYTES - HEADER_BYTES - p.items.length * POINTER_BYTES - versions * TUPLE_BYTES
}

/** Free space an INSERT must leave alone. */
export const reserved = (f: Fillfactor) => Math.floor((PAGE_BYTES * (100 - f)) / 100)

/** Room for one more version, with a new line pointer unless an unused one is there. */
const fits = (p: HeapPage, keep = 0) =>
  freeBytes(p) - (p.items.some((i) => i.kind === 'unused') ? 0 : POINTER_BYTES) >=
  TUPLE_BYTES + keep

export const isDead = (i: Item) => i.kind === 'normal' && i.xmax !== null

function live(s: HeapState, product: number): Address | null {
  for (const [page, p] of s.pages.entries()) {
    const at = p.items.findIndex(
      (i) => i.kind === 'normal' && i.product === product && i.xmax === null,
    )
    if (at !== -1) return { page, lp: at + 1 }
  }
  return null
}

const itemAt = (s: HeapState, a: Address) => s.pages[a.page]?.items[a.lp - 1]

function put(p: HeapPage, item: Item): { page: HeapPage; lp: number } {
  const free = p.items.findIndex((i) => i.kind === 'unused')
  if (free === -1) return { page: { ...p, items: [...p.items, item] }, lp: p.items.length + 1 }
  return { page: { ...p, items: p.items.with(free, item) }, lp: free + 1 }
}

/** Drops dead versions from one page. Line pointers that an index uses must stay. */
export function prune(p: HeapPage): HeapPage {
  const items = [...p.items]
  for (const [i, root] of p.items.entries()) {
    if (root.kind !== 'redirect' && !(root.kind === 'normal' && !root.heapOnly)) continue
    if (root.kind === 'normal' && root.xmax === null) continue
    // Follow the HOT chain to the first version that is still live.
    let lp = root.kind === 'redirect' ? root.to : hotNext(p, root)
    while (lp !== null) {
      const item = p.items[lp - 1]
      if (item?.kind !== 'normal' || item.xmax === null) break
      items[lp - 1] = { kind: 'unused' }
      lp = hotNext(p, item)
    }
    items[i] = lp === null ? { kind: 'dead' } : { kind: 'redirect', to: lp }
  }
  return { items, full: false }
}

/** The next version, if it was a HOT update: on the same page and without index entries. */
function hotNext(p: HeapPage, item: Extract<Item, { kind: 'normal' }>): number | null {
  if (!item.next) return null
  const next = p.items[item.next.lp - 1]
  return next?.kind === 'normal' && next.heapOnly && next.xmin === item.xmax ? item.next.lp : null
}

/** Whoever reads a page prunes it when it is nearly full and holds dead versions. */
function onAccess(s: HeapState, page: number): { s: HeapState; note: string } {
  const p = s.pages[page]
  const low = p && freeBytes(p) - POINTER_BYTES < Math.max(reserved(s.fillfactor), PAGE_BYTES / 10)
  if (!p?.items.some(isDead) || !(p.full || low)) return { s, note: '' }
  const n = p.items.filter(isDead).length
  return {
    s: { ...s, pages: s.pages.with(page, prune(p)) },
    note: `Page ${page} is short of space, so it is pruned first: ${n} dead version${n === 1 ? '' : 's'} removed. `,
  }
}

/** Follows every index entry of a product, as an index scan does. */
export function lookup(s: HeapState, product: number): { path: Address[]; found: Address | null } {
  const path: Address[] = []
  for (const entry of s.byProduct.filter((e) => e.key === product)) {
    let at: Address | null = entry.at
    while (at) {
      const { page }: Address = at
      const item: Item | undefined = itemAt(s, at)
      path.push(at)
      if (item?.kind === 'redirect') at = { page, lp: item.to }
      else if (item?.kind === 'normal') {
        if (item.xmax === null) return { path, found: at }
        const next: number | null = s.pages[page] ? hotNext(s.pages[page], item) : null
        at = next === null ? null : { page, lp: next }
      } else at = null
    }
  }
  return { path, found: null }
}

type Step = ReturnType<Machine<HeapState, HeapEvent>['step']>

function select(before: HeapState, product: number): Step {
  const first = lookup(before, product)
  if (!first.found) return null
  const { s, note } = onAccess(before, first.found.page)
  const { path, found } = lookup(s, product)
  if (!found) return null
  const item = itemAt(s, found)
  const hops = path.map((a) => {
    const i = itemAt(s, a)
    return i?.kind === 'redirect'
      ? `${ctid(a)}, a redirect`
      : i?.kind === 'dead'
        ? `${ctid(a)}, nothing there`
        : i && isDead(i)
          ? `${ctid(a)}, an old version`
          : ctid(a)
  })
  return {
    state: { ...s, path, lookups: s.lookups + 1 },
    note: `${note}The index on product_id leads to ${hops.join(', then ')}: qty ${item?.kind === 'normal' ? item.qty : ''}.`,
  }
}

function update(before: HeapState, product: number): Step {
  const start = live(before, product)
  if (!start) return null
  const { s, note } = onAccess(before, start.page)
  const at = live(s, product)
  const old = at && itemAt(s, at)
  const page = at && s.pages[at.page]
  if (!at || !page || old?.kind !== 'normal') return null
  const xid = s.nextXid
  const room = fits(page)
  const hot = room && s.byQty === null
  let target = room ? at.page : s.pages.findIndex((p, i) => i !== at.page && fits(p, 0))
  if (target === -1) target = s.pages.length
  if (target >= MAX_PAGES) return null

  const pages = [...s.pages]
  const made = put(pages[target] ?? { items: [], full: false }, {
    kind: 'normal',
    product,
    qty: old.qty - 1,
    xmin: xid,
    xmax: null,
    heapOnly: hot,
    next: null,
  })
  pages[target] = made.page
  const to: Address = { page: target, lp: made.lp }
  const home = pages[at.page] as HeapPage
  pages[at.page] = {
    items: home.items.with(at.lp - 1, { ...old, xmax: xid, next: to }),
    full: home.full || !room,
  }
  return {
    state: {
      ...s,
      pages,
      byProduct: hot ? s.byProduct : [...s.byProduct, { key: product, at: to }],
      byQty: s.byQty && [...s.byQty, { key: old.qty - 1, at: to }],
      nextXid: xid + 1,
      updates: s.updates + 1,
      hot: s.hot + (hot ? 1 : 0),
      path: [],
    },
    note:
      `${note}T${xid} updates product ${product}: ${ctid(at)} gets xmax ${xid}, and the new version is written at ${ctid(to)}. ` +
      (hot
        ? 'Same page, and no indexed column changed: a HOT update, with no new index entry.'
        : room
          ? 'It fits on the same page, but qty is indexed. So this is not a HOT update, and both indexes get a new entry.'
          : `Page ${at.page} had no room for ${num(TUPLE_BYTES)} bytes. This is not a HOT update, and ${s.byQty ? 'both indexes get' : 'the index gets'} a new entry.`),
  }
}

function insert(s: HeapState): Step {
  const keep = reserved(s.fillfactor)
  const found = s.pages.findIndex((p) => fits(p, keep))
  const target = found === -1 ? s.pages.length : found
  if (target >= MAX_PAGES) return null
  const product = s.nextProduct
  const { page, lp } = put(s.pages[target] ?? { items: [], full: false }, {
    kind: 'normal',
    product,
    qty: 10,
    xmin: s.nextXid,
    xmax: null,
    heapOnly: false,
    next: null,
  })
  const at = { page: target, lp }
  const pages = [...s.pages]
  pages[target] = page
  const reused = lp <= (s.pages[target]?.items.length ?? 0)
  return {
    state: {
      ...s,
      pages,
      byProduct: [...s.byProduct, { key: product, at }],
      byQty: s.byQty && [...s.byQty, { key: 10, at }],
      nextXid: s.nextXid + 1,
      nextProduct: product + 1,
      path: [],
      done: { ...s.done, inserted: true },
    },
    note:
      `INSERT writes product ${product} at ${ctid(at)}. ` +
      (reused
        ? `Line pointer ${lp} was unused, so it is used again.`
        : `A new line pointer grows from the start of the page, and the row fills in from the end.`) +
      (found === -1 && s.pages.length > 0
        ? s.pages.some((p) => fits(p))
          ? ` Page 0 still has room, but fillfactor ${s.fillfactor} keeps it for updates.`
          : ' No earlier page had room.'
        : ''),
  }
}

function vacuum(s: HeapState): Step {
  const pruned = s.pages.map((p) => (p.items.some(isDead) ? prune(p) : p))
  const versions = s.pages.flatMap((p) => p.items).filter(isDead).length
  const isGone = (a: Address) => pruned[a.page]?.items[a.lp - 1]?.kind === 'dead'
  const gone = pruned.flatMap((p) => p.items).filter((i) => i.kind === 'dead').length
  if (versions === 0 && gone === 0) return null
  const keep = (entries: readonly IndexEntry[]) => entries.filter((e) => !isGone(e.at))
  const byProduct = keep(s.byProduct)
  const removed =
    s.byProduct.length - byProduct.length + (s.byQty ? s.byQty.length - keep(s.byQty).length : 0)
  const pages: HeapPage[] = pruned.map((p) => ({
    ...p,
    items: p.items.map((i) => (i.kind === 'dead' ? { kind: 'unused' } : i)),
  }))
  while (pages.length > 1 && pages.at(-1)?.items.every((i) => i.kind === 'unused')) pages.pop()
  return {
    state: {
      ...s,
      pages,
      byProduct,
      byQty: s.byQty && keep(s.byQty),
      path: [],
      done: { ...s.done, vacuumed: true },
    },
    note:
      `VACUUM removes ${versions} dead version${versions === 1 ? '' : 's'} and ${removed} index ${removed === 1 ? 'entry' : 'entries'}. ` +
      (gone > 0
        ? 'With no index entry left, those line pointers become unused.'
        : 'A line pointer that an index uses stays as a redirect to the newest version.'),
  }
}

function load(fillfactor: Fillfactor): HeapState {
  let s: HeapState = {
    fillfactor,
    pages: [{ items: [], full: false }],
    byProduct: [],
    byQty: null,
    nextXid: 700,
    nextProduct: 7,
    updates: 0,
    hot: 0,
    path: [],
    lookups: 0,
    done: { deleted: false, vacuumed: false, inserted: false },
    question: null,
  }
  for (;;) {
    const out = insert(s)
    if (!out || out.state.pages.length > 1) break
    s = out.state
  }
  return { ...s, nextXid: 801, done: { ...s.done, inserted: false } }
}

export const rowsPerPage = (f: Fillfactor) => load(f).pages[0]?.items.length ?? 0

/** Asked once, before the first update. */
function ask(s: HeapState): Question | null {
  const at = live(s, 7)
  const out = update(s, 7)
  if (!at || !out) return null
  const to = live(out.state, 7)
  const hot = out.state.hot > s.hot
  const free = num(freeBytes(s.pages[at.page] as HeapPage))
  return {
    answer: to?.page === 0 ? (hot ? WHERE[0] : WHERE[1]) : WHERE[2],
    why: hot
      ? `Page 0 has ${free} bytes free and qty is not indexed, so the update stays on the page and the index is left alone.`
      : to?.page === 0
        ? 'There is room on the page, but the changed column is indexed, so every index needs an entry for the new address.'
        : `Page 0 has only ${free} bytes free, and the new version needs ${num(TUPLE_BYTES)}. It moves to another page, and the index needs its new address.`,
    revealed: false,
  }
}

function base(s: HeapState, e: HeapEvent): Step {
  switch (e.type) {
    case 'select':
      return select(s, e.product)
    case 'update':
      return update(s, e.product)
    case 'insert':
      return insert(s)
    case 'vacuum':
      return vacuum(s)
    case 'delete': {
      const at = live(s, e.product)
      const p = at && s.pages[at.page]
      const item = at && itemAt(s, at)
      if (!at || !p || item?.kind !== 'normal') return null
      const xid = s.nextXid
      const items = p.items.with(at.lp - 1, { ...item, xmax: xid })
      return {
        state: {
          ...s,
          pages: s.pages.with(at.page, { ...p, items }),
          nextXid: xid + 1,
          path: [],
          done: { ...s.done, deleted: true },
        },
        note: `T${xid} deletes product ${e.product}. It only sets xmax ${xid} at ${ctid(at)}. The bytes and the index entry stay until a cleanup.`,
      }
    }
    case 'qty-index': {
      const rows = s.pages.flatMap((p, page) =>
        p.items.flatMap((i, k) =>
          i.kind === 'normal' && i.xmax === null ? [{ key: i.qty, at: { page, lp: k + 1 } }] : [],
        ),
      )
      // An index entry for a heap-only version points at the start of its chain.
      const root = (a: Address) => {
        const entry = s.byProduct.find((e) => {
          const item = itemAt(s, a)
          return (
            item?.kind === 'normal' &&
            item.heapOnly &&
            e.key === item.product &&
            e.at.page === a.page &&
            lookup({ ...s, byProduct: [e] }, e.key).found !== null
          )
        })
        return entry?.at ?? a
      }
      return {
        state: {
          ...s,
          byQty: s.byQty ? null : rows.map((r) => ({ ...r, at: root(r.at) })),
          path: [],
        },
        note: s.byQty
          ? 'The index on qty is dropped.'
          : 'CREATE INDEX on qty adds one entry per row. From now on, an update of qty changes an indexed column.',
      }
    }
    case 'predict':
      if (!s.question || s.question.prediction !== undefined || s.question.revealed) return null
      return {
        state: { ...s, question: { ...s.question, prediction: e.value } },
        note: 'Now run the update.',
      }
  }
}

export function heap(fillfactor: Fillfactor): Machine<HeapState, HeapEvent> {
  const initial = load(fillfactor)
  const rows = rowsPerPage(fillfactor)
  return {
    initial,
    intro: `Page 0 of inventory was filled with ${rows} products at fillfactor ${fillfactor}. Each line pointer leads to one row version. Press Forward, or run your own statements.`,
    step(s, e) {
      const out = base(s, e)
      if (!out || e.type === 'predict') return out
      let { question } = out.state
      if (question && !question.revealed) {
        const answered = question.prediction !== undefined
        question =
          e.type === 'update' && e.product === 7 && answered
            ? { ...question, revealed: true }
            : null
      } else if (!question && e.type === 'select' && s.updates === 0) question = ask(out.state)
      return { ...out, state: { ...out.state, question } }
    },
    next(s) {
      if (s.question && !s.question.revealed && s.question.prediction === undefined) return null
      const seven = live(s, 7) !== null
      if (s.lookups === 0 && seven) return { type: 'select', product: 7 }
      if (s.updates === 0 && seven) return { type: 'update', product: 7 }
      if (s.lookups === 1 && seven) return { type: 'select', product: 7 }
      if (s.updates === 1 && live(s, 8)) return { type: 'update', product: 8 }
      if (!s.done.deleted && live(s, 9)) return { type: 'delete', product: 9 }
      if (!s.done.vacuumed && vacuum(s)) return { type: 'vacuum' }
      return s.done.inserted || !insert(s) ? null : { type: 'insert' }
    },
  }
}

/** Every index entry must still lead to its row: the rule HOT, pruning and vacuum all keep. */
export function indexFindsAll(s: HeapState): boolean {
  const rows = s.pages.flatMap((p, page) =>
    p.items.flatMap((i, k) =>
      i.kind === 'normal' && i.xmax === null ? [{ product: i.product, page, lp: k + 1 }] : [],
    ),
  )
  return rows.every((r) => {
    const { found } = lookup(s, r.product)
    return found !== null && same(found, r)
  })
}

export function code(s: HeapState): string[] {
  return [
    'CREATE TABLE inventory (…)',
    `  WITH (fillfactor = ${s.fillfactor});`,
    'SELECT ctid, qty FROM inventory',
    '  WHERE product_id = 7;',
    'UPDATE inventory SET qty = qty - 1',
    '  WHERE product_id = 7;',
    'DELETE FROM inventory',
    '  WHERE product_id = 9;',
    'VACUUM inventory;',
    'INSERT INTO inventory VALUES (…);',
    'CREATE INDEX ON inventory (qty);',
  ]
}

const LINES: Record<HeapEvent['type'], readonly number[]> = {
  select: [2, 3],
  update: [4, 5],
  delete: [6, 7],
  vacuum: [8],
  insert: [9],
  'qty-index': [10],
  predict: [],
}
export const currentLines = (e: HeapEvent | null) => (e ? LINES[e.type] : [])
