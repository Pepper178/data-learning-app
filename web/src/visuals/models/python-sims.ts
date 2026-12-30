// The See simulations of the Python topic, as pure machines.
import type { Machine } from '../kit/sim'
import { row, table, type Row, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

const each = <K extends string, V>(keys: readonly K[], make: (k: K) => V) =>
  Object.fromEntries(keys.map((k) => [k, make(k)])) as Record<K, V>

// ---------- 01: find the customer ----------

export type Lookup = 'list' | 'dict'
export const LOOKUPS: readonly Lookup[] = ['list', 'dict']
export const CUSTOMERS = ['ben', 'eva', 'ana', 'cho'] as const
export const ORDERS = ['ana', 'cho', 'ana'] as const
export interface JoinState {
  built: boolean
  order: number
  /** Position the search looked at last, or -1 between two orders. */
  at: number
  looks: number
}
export interface JoinEvent {
  type: 'look'
}
export const allLooks: Record<Lookup, number> = {
  list: ORDERS.reduce((n, o) => n + CUSTOMERS.indexOf(o) + 1, 0),
  dict: CUSTOMERS.length + ORDERS.length,
}
export const JOINS = each(LOOKUPS, (how) =>
  predictOnce<JoinState, JoinEvent>(
    {
      initial: { built: how === 'list', order: 0, at: -1, looks: 0 },
      intro:
        how === 'list'
          ? 'Three orders need the city of their customer. The list has four customers.'
          : 'Three orders need the city of their customer. First, the dict must be built.',
      step(s) {
        const name = ORDERS[s.order]
        if (!name) return null
        if (!s.built)
          return {
            state: { ...s, built: true, looks: CUSTOMERS.length },
            note: 'One loop over the four customers builds the dict. This happens only once.',
          }
        const at = how === 'dict' ? CUSTOMERS.indexOf(name) : s.at + 1
        const found = CUSTOMERS[at] === name
        const looks = s.looks + 1
        return found
          ? {
              state: { ...s, at: -1, order: s.order + 1, looks },
              note:
                how === 'dict'
                  ? `Order ${s.order + 1}: the dict leads to ${name} in one look.`
                  : `Order ${s.order + 1}: ${name} is found at place ${at + 1}. The next order starts at the top again.`,
            }
          : {
              state: { ...s, at, looks },
              note: `Order ${s.order + 1} needs ${name}. Place ${at + 1} is ${CUSTOMERS[at]}, so go on.`,
            }
      },
      next: (s) => (s.order < ORDERS.length ? { type: 'look' } : null),
    },
    {
      ask: (s) =>
        s.looks === 0
          ? {
              text: 'How many looks do all three orders need?',
              options: ['3', '7', '10', '12'],
              answer: String(allLooks[how]),
              why:
                how === 'list'
                  ? '3 + 4 + 3. Each search starts at the top of the list.'
                  : '4 to build the dict, and then 1 for each order.',
            }
          : null,
      decides: (_, s) => s.looks === allLooks[how] - 1,
    },
  ),
)

// ---------- 02: the default list ----------

export type DefaultKind = 'list' | 'none' | 'copy'
export const DEFAULTS: Record<DefaultKind, { label: string; code: readonly string[] }> = {
  list: {
    label: 'batch=[]',
    code: ['def add(row, batch=[]):', '    batch.append(row)', '    return batch'],
  },
  none: {
    label: 'batch=None',
    code: [
      'def add(row, batch=None):',
      '    if batch is None:',
      '        batch = []',
      '    batch.append(row)',
      '    return batch',
    ],
  },
  copy: {
    label: 'batch=()',
    code: ['def add(row, batch=()):', '    return [*batch, row]'],
  },
}
export const DEFAULT_IDS = Object.keys(DEFAULTS) as DefaultKind[]
export interface CallState {
  calls: number
  kept: readonly string[]
  mine: readonly string[]
  returned: readonly string[] | null
}
export type CallEvent = { type: 'plain' } | { type: 'mine' }
export const showList = (l: readonly string[]) => `[${l.map((x) => `'${x}'`).join(', ')}]`
export const CALLS = each(DEFAULT_IDS, (kind): Machine<CallState, CallEvent> => ({
  initial: { calls: 0, kept: [], mine: [], returned: null },
  intro: 'mine is your own, empty list. Call the function with it, or without a list.',
  step(s, e) {
    const x = 'abcd'[s.calls]
    if (!x) return null
    const calls = s.calls + 1
    if (e.type === 'mine') {
      const returned = [...s.mine, x]
      return kind === 'copy'
        ? {
            state: { ...s, calls, returned },
            note: `You get a new list. mine still has ${s.mine.length} rows, so you must keep the result yourself.`,
          }
        : {
            state: { ...s, calls, mine: returned, returned },
            note: `The function appends ${x} to your list. That is what you asked for.`,
          }
    }
    if (kind === 'list') {
      const kept = [...s.kept, x]
      return {
        state: { ...s, calls, kept, returned: kept },
        note:
          kept.length === 1
            ? 'Looks right. But the row now sits in the default list, which stays for the next call.'
            : `You asked for ${x} and got ${kept.length} rows. The default list remembers the earlier calls.`,
      }
    }
    return {
      state: { ...s, calls, returned: [x] },
      note: `A new list with ${x} only. Nothing is left from earlier calls.`,
    }
  },
  next: (s) => (s.calls >= 4 ? null : s.calls === 2 ? { type: 'mine' } : { type: 'plain' }),
}))

// ---------- 03: objects ----------

export interface BatchState {
  orders: number
  clicks: number
  closed: boolean
  error: string | null
  last: BatchEvent['type'] | null
  /** What was tried so far, in alphabetical order. */
  tried: readonly string[]
}
export type BatchEvent = { type: 'orders' | 'clicks' | 'close' | 'count' | 'zero' }
export const BATCH_CODE: Record<BatchEvent['type'], string> = {
  orders: 'orders.add(row)',
  clicks: 'clicks.add(row)',
  close: 'orders.close()',
  count: 'orders.count = 0',
  zero: 'Batch(size=0)',
}
export const BATCHES: Machine<BatchState, BatchEvent> = {
  initial: { orders: 0, clicks: 0, closed: false, error: null, last: null, tried: [] },
  intro: 'One class Batch, two objects. Both start empty and open.',
  step(s, e) {
    const tried = s.tried.includes(e.type) ? s.tried : [...s.tried, e.type].sort()
    const ok = { ...s, tried, last: e.type, error: null }
    const fail = (error: string, note: string) => ({ state: { ...ok, error }, note })
    switch (e.type) {
      case 'orders':
        if (s.closed)
          return fail(
            'RuntimeError: batch is closed',
            'The object protects its rule: nothing can be added after close(). Its rows are unchanged.',
          )
        return s.orders >= 3
          ? null
          : {
              state: { ...ok, orders: s.orders + 1 },
              note: 'Only orders gets the row. clicks has a list of its own.',
            }
      case 'clicks':
        return s.clicks >= 3
          ? null
          : {
              state: { ...ok, clicks: s.clicks + 1 },
              note: 'Only clicks gets the row. The method is shared, the data is not.',
            }
      case 'close':
        return s.closed
          ? null
          : {
              state: { ...ok, closed: true },
              note: 'orders is closed now. clicks is still open: the state belongs to one object.',
            }
      case 'count':
        return fail(
          'AttributeError: no setter',
          'count is a property that is computed from the rows. It cannot be set from outside.',
        )
      case 'zero':
        return fail(
          'ValueError: size must be positive',
          '__init__ refuses the value, so an object with a wrong size never exists.',
        )
    }
  },
  next(s) {
    if (s.orders === 0 && !s.closed) return { type: 'orders' }
    if (s.clicks === 0) return { type: 'clicks' }
    if (!s.closed) return { type: 'close' }
    if (s.last === 'close' || (s.closed && s.last === 'clicks')) return { type: 'orders' }
    if (!s.tried.includes('count')) return { type: 'count' }
    return s.tried.includes('zero') ? null : { type: 'zero' }
  },
}

// ---------- 04: classes to write ----------

export const SOURCES = ['Csv', 'Api', 'Kafka'] as const
export const SINKS = ['Postgres', 'S3', 'Iceberg'] as const
export type Design = 'inherit' | 'compose'
export const DESIGNS: readonly Design[] = ['inherit', 'compose']
export interface PartsState {
  sources: number
  sinks: number
  /** Classes that the last change added. */
  added: number
}
export type PartsEvent = { type: 'source' | 'sink' }
export function classNames(design: Design, s: PartsState): string[] {
  const sources = SOURCES.slice(0, s.sources)
  const sinks = SINKS.slice(0, s.sinks)
  return design === 'inherit'
    ? sources.flatMap((a) => sinks.map((b) => `${a}To${b}`))
    : [...sources.map((a) => `${a}Source`), ...sinks.map((b) => `${b}Sink`), 'Pipeline']
}
export const PARTS = each(DESIGNS, (design) =>
  predictOnce<PartsState, PartsEvent>(
    {
      initial: { sources: 2, sinks: 2, added: 0 },
      intro: 'Files and an API can be loaded to Postgres and S3. Add one more source.',
      step(s, e) {
        const key = e.type === 'source' ? 'sources' : 'sinks'
        if (s[key] === 3) return null
        const state = { ...s, [key]: 3 }
        const before = new Set(classNames(design, s))
        const added = classNames(design, state).filter((n) => !before.has(n))
        return {
          state: { ...state, added: added.length },
          note:
            design === 'inherit'
              ? `${added.length} new classes: ${added.join(', ')}. Each pair needs its own.`
              : `One new class: ${added.join('')}. It works with all the others as they are.`,
        }
      },
      next: (s) => (s.sources < 3 ? { type: 'source' } : s.sinks < 3 ? { type: 'sink' } : null),
    },
    {
      ask: (s) =>
        s.sources === 2 && s.sinks === 2
          ? {
              text: 'How many new classes does Kafka as a third source need?',
              options: ['1', '2', '3', '4'],
              answer: design === 'inherit' ? '2' : '1',
              why:
                design === 'inherit'
                  ? 'One for each of the two targets.'
                  : 'Only KafkaSource. The pipeline and the targets stay.',
            }
          : null,
      decides: (e) => e.type === 'source',
    },
  ),
)

// ---------- 05: round trip ----------

export type Format = 'csv' | 'json' | 'parquet'
export const FORMATS: readonly Format[] = ['csv', 'json', 'parquet']
const BEFORE = [
  ['zip', "'01067'"],
  ['amount', 'None'],
  ['day', 'date(2026, 3, 1)'],
  ['active', 'False'],
] as const
const AFTER: Record<Format, readonly string[]> = {
  csv: ["'01067'", "''", "'2026-03-01'", "'False'"],
  json: ["'01067'", 'None', "'2026-03-01'", 'False'],
  parquet: BEFORE.map(([, v]) => v),
}
export const unchanged = (f: Format) => BEFORE.filter(([, v], i) => AFTER[f][i] === v).length
export interface TripState {
  stage: number
}
export interface TripEvent {
  type: 'go'
}
export const FORMAT_CODE: Record<Format, readonly string[]> = {
  csv: ['csv.writer(f).writerow(values)', 'next(csv.reader(f))'],
  json: ['json.dump(row, f, default=str)', 'json.load(f)'],
  parquet: ['pq.write_table(table, path)', 'pq.read_table(path)'],
}
export const tripTable = (f: Format, stage: number): TableData =>
  table(
    stage < 2 ? 'Your row' : 'What the next program gets',
    ['Field', 'Value'],
    BEFORE.map(([name, v], i) => {
      if (stage < 2) return row([name, v])
      const after = AFTER[f][i] ?? ''
      return after === v
        ? row([name, after], 'active', 'the same')
        : row([name, after], 'failed', 'now a text')
    }),
  )
export const TRIPS = each(FORMATS, (f) =>
  predictOnce<TripState, TripEvent>(
    {
      initial: { stage: 0 },
      intro: 'A row with a text, a missing amount, a date and a flag.',
      step: (s) =>
        s.stage === 0
          ? {
              state: { stage: 1 },
              note: {
                csv: 'The file has the line 01067,,2026-03-01,False. It says nothing about types.',
                json: 'The file has {"zip": "01067", "amount": null, "day": "2026-03-01", "active": false}. JSON knows no dates.',
                parquet: 'The file has the values and a schema: string, double, date32, bool.',
              }[f],
            }
          : s.stage === 1
            ? {
                state: { stage: 2 },
                note: {
                  csv: "All fields are texts. 'False' is true in an if, and the missing amount is ''.",
                  json: 'Text, null and false come back. The date is a text, and you must convert it.',
                  parquet: 'All four values have their type again.',
                }[f],
              }
            : null,
      next: (s) => (s.stage < 2 ? { type: 'go' } : null),
    },
    {
      ask: (s) =>
        s.stage === 1
          ? {
              text: 'How many of the four values come back unchanged?',
              options: ['1', '2', '3', '4'],
              answer: String(unchanged(f)),
              why: {
                csv: 'Only zip, because it was a text before.',
                json: 'All but the date.',
                parquet: 'The schema travels with the data.',
              }[f],
            }
          : null,
      decides: (_, s) => s.stage === 1,
    },
  ),
)

// ---------- 06: list or generator ----------

export type Pipe = 'list' | 'generator'
export const PIPES: readonly Pipe[] = ['list', 'generator']
export const AMOUNTS = [20, 5, 30, 8] as const
export const bigOnes = AMOUNTS.filter((a) => a >= 10)
export interface PipeState {
  step: number
  held: number
  most: number
  total: number
}
export interface PipeEvent {
  type: 'go'
}
export const pipeSteps: Record<Pipe, number> = { list: 3, generator: AMOUNTS.length }
export function pipeTable(how: Pipe, s: PipeState): TableData {
  const rows: Row[] = AMOUNTS.map((a, i) => {
    const big = a >= 10
    const cells = [`row ${i + 1}`, a]
    if (how === 'generator') {
      if (i > s.step - 1) return row(cells, undefined, 'in the file')
      return big ? row(cells, 'active', 'added') : row(cells, 'stale', 'dropped')
    }
    if (s.step === 0) return row(cells, undefined, 'in the file')
    if (s.step === 1) return row(cells, 'active', 'in list rows')
    if (!big) return row(cells, 'active', 'in list rows')
    return row(cells, 'active', s.step === 2 ? 'in both lists' : 'in both, added')
  })
  return table('Rows', ['Row', 'amount'], rows)
}
export const PIPE_RUNS = each(PIPES, (how): Machine<PipeState, PipeEvent> => ({
  initial: { step: 0, held: 0, most: 0, total: 0 },
  intro: 'A file with four rows. The job adds up all amounts of 10 or more.',
  step(s) {
    if (s.step >= pipeSteps[how]) return null
    const step = s.step + 1
    if (how === 'generator') {
      const a = AMOUNTS[s.step] ?? 0
      const big = a >= 10
      return {
        state: { step, held: 1, most: 1, total: s.total + (big ? a : 0) },
        note: `sum asks for a value. Row ${step} is read and tested${
          big ? `, and ${a} is added.` : `. ${a} is too small, so the next row is asked for.`
        } The row before it is gone from memory.`,
      }
    }
    const held = step === 1 ? AMOUNTS.length : AMOUNTS.length + bigOnes.length
    return {
      state: { step, held, most: held, total: step === 3 ? bigOnes.reduce((a, b) => a + b, 0) : 0 },
      note: [
        'The whole file is read into the list rows.',
        'A second list, big, is built. The first one is still there.',
        'Only now does the sum start. Both lists stay in memory until the end.',
      ][s.step] as string,
    }
  },
  next: (s) => (s.step < pipeSteps[how] ? { type: 'go' } : null),
}))

// ---------- 07: retries ----------

export type Fault = 'short' | 'down' | 'password'
export const FAULTS: Record<Fault, string> = {
  short: 'Short network fault',
  down: 'Server is down',
  password: 'Wrong password',
}
export const FAULT_IDS = Object.keys(FAULTS) as Fault[]
export type Limit = '2' | '4'
export interface RetryState {
  tries: number
  waited: number
  result: 'open' | 'ok' | 'failed'
}
export interface RetryEvent {
  type: 'go'
}
export function retryMachine(fault: Fault, limit: number): Machine<RetryState, RetryEvent> {
  return {
    initial: { tries: 0, waited: 0, result: 'open' },
    intro: `The job may try ${limit} times. The waits are 1, 2 and 4 seconds, here without the random part.`,
    step(s) {
      if (s.result !== 'open') return null
      const tries = s.tries + 1
      const waited = s.waited + (tries > 1 ? 2 ** (tries - 2) : 0)
      const at = `Attempt ${tries}, after ${waited} s of waiting: `
      if (fault === 'password')
        return {
          state: { tries, waited, result: 'failed' },
          note: `${at}wrong password. This will not get better, so the error is raised at once.`,
        }
      if (fault === 'short' && tries === 3)
        return {
          state: { tries, waited, result: 'ok' },
          note: `${at}it works. The network was back, and nobody had to get up.`,
        }
      return tries === limit
        ? {
            state: { tries, waited, result: 'failed' },
            note: `${at}timeout. That was the last one, so the job raises the error and turns red.`,
          }
        : {
            state: { tries, waited, result: 'open' },
            note: `${at}timeout. Wait ${2 ** (tries - 1)} s, then try again.`,
          }
    },
    next: (s) => (s.result === 'open' ? { type: 'go' } : null),
  }
}
export function retryRows(fault: Fault, s: RetryState): Row[] {
  return Array.from({ length: s.tries }, (_, i) => {
    const second = i === 0 ? 0 : 2 ** i - 1
    const cells = [i + 1, `${second} s`]
    if (fault === 'password') return row(cells, 'failed', 'wrong password')
    return fault === 'short' && i === 2
      ? row(cells, 'active', 'works')
      : row(cells, 'failed', 'timeout')
  })
}

// ---------- 08: pages ----------

export type Paging = 'offset' | 'cursor'
export const PAGINGS: readonly Paging[] = ['offset', 'cursor']
export interface PageState {
  /** Newest first. */
  shop: readonly number[]
  got: readonly number[]
  pages: number
  added: boolean
  deleted: boolean
  done: boolean
}
export type PageEvent = { type: 'page' | 'add' | 'delete' }
const FIRST = [107, 106, 105, 104, 103, 102, 101] as const
export const doubled = (s: PageState) => s.got.length - new Set(s.got).size
/** Orders that were there from start to end and were never read. */
export const missed = (s: PageState) =>
  s.done ? FIRST.filter((o) => s.shop.includes(o) && !s.got.includes(o)).length : 0
export function pageTable(s: PageState): TableData {
  const orders = [...(s.added ? [108] : []), ...FIRST]
  return table(
    'Orders, newest first',
    ['order', 'in the shop', 'in your copy'],
    orders.map((o) => {
      const there = s.shop.includes(o)
      const times = s.got.filter((g) => g === o).length
      const cells = [o, there ? 'yes' : 'deleted', times === 2 ? 'twice' : times ? 'yes' : '–']
      if (times === 2) return row(cells, 'failed', 'double')
      if (times === 1) return row(cells, 'active')
      if (!s.done || !there) return row(cells)
      return o === 108 ? row(cells, undefined, 'for the next run') : row(cells, 'failed', 'missed')
    }),
  )
}
export const PAGES = each(PAGINGS, (how): Machine<PageState, PageEvent> => ({
  initial: { shop: FIRST, got: [], pages: 0, added: false, deleted: false, done: false },
  intro: 'Seven orders, newest first, in pages of three. Read a page, then change the shop.',
  step(s, e) {
    if (e.type === 'add') {
      if (s.added || s.done) return null
      return {
        state: { ...s, added: true, shop: [108, ...s.shop] },
        note: 'Order 108 comes in at the top. All others move down by one place.',
      }
    }
    if (e.type === 'delete') {
      if (s.deleted || s.done) return null
      return {
        state: { ...s, deleted: true, shop: s.shop.filter((o) => o !== 106) },
        note: 'Order 106 is deleted. All older orders move up by one place.',
      }
    }
    if (s.done) return null
    const last = s.got.at(-1)
    const page = (
      how === 'offset'
        ? s.shop.slice(s.pages * 3)
        : s.shop.filter((o) => last === undefined || o < last)
    ).slice(0, 3)
    const state = {
      ...s,
      got: [...s.got, ...page],
      pages: s.pages + 1,
      done: page.length < 3,
    }
    const asked =
      how === 'offset'
        ? `Skip ${s.pages * 3}, give 3`
        : last === undefined
          ? 'Give the first 3'
          : `Give 3 after order ${last}`
    const result = page.length ? page.join(', ') : 'nothing'
    const d = doubled(state)
    const m = missed(state)
    return {
      state,
      note: `${asked}: ${result}.${
        state.done
          ? d || m
            ? ` That was the last page: ${d} doubled, ${m} missed, and no error.`
            : ' That was the last page, and your copy is right.'
          : ''
      }`,
    }
  },
  next: (s) =>
    s.done
      ? null
      : s.pages === 1 && !s.added && !s.deleted
        ? { type: how === 'offset' ? 'delete' : 'add' }
        : { type: 'page' },
}))

// ---------- 09 and 12: run, crash, run again ----------

export type LoadWay = 'each' | 'transaction' | 'upsert'
export type FileWay = 'append' | 'overwrite' | 'rename'
export type Way = LoadWay | FileWay
export const LOAD_WAYS: readonly LoadWay[] = ['each', 'transaction', 'upsert']
export const FILE_WAYS: readonly FileWay[] = ['append', 'overwrite', 'rename']
export const WAYS: Record<Way, { label: string; code: readonly string[] }> = {
  each: {
    label: 'Insert, commit each',
    code: ['for order in orders:', '    insert(order)', '    conn.commit()'],
  },
  transaction: {
    label: 'One transaction',
    code: [
      'with conn.transaction():',
      '    delete(day)',
      '    for order in orders:',
      '        insert(order)',
    ],
  },
  upsert: {
    label: 'Upsert, commit each',
    code: ['for order in orders:', '    upsert(order)', '    conn.commit()'],
  },
  append: {
    label: 'Append',
    code: ['with open(target, "a") as f:', '    for order in orders:', '        write(f, order)'],
  },
  overwrite: {
    label: 'Overwrite',
    code: ['with open(target, "w") as f:', '    for order in orders:', '        write(f, order)'],
  },
  rename: {
    label: 'New file, rename',
    code: [
      'with open(tmp, "w") as f:',
      '    for order in orders:',
      '        write(f, order)',
      'os.replace(tmp, target)',
    ],
  },
}
export const DAY = [1, 2, 3] as const
export interface RunState {
  rows: readonly number[]
  runs: number
  crashed: boolean
}
export type RunEvent = { type: 'run' | 'crash' }
export const right = (rows: readonly number[]) =>
  rows.length === DAY.length && DAY.every((d) => rows.includes(d))
/** What a reader sees after the job wrote the first `n` orders and then ended. */
export function afterRun(way: Way, rows: readonly number[], n: number): readonly number[] {
  const part = DAY.slice(0, n)
  const complete = n === DAY.length
  switch (way) {
    case 'each':
    case 'append':
      return [...rows, ...part]
    case 'transaction':
    case 'rename':
      return complete ? part : rows
    case 'overwrite':
      return part
    case 'upsert':
      return [...rows, ...part.filter((o) => !rows.includes(o))]
  }
}
export const RUNS = each([...LOAD_WAYS, ...FILE_WAYS], (way) =>
  predictOnce<RunState, RunEvent>(
    {
      initial: { rows: [], runs: 0, crashed: false },
      intro: 'The day has three orders. The scheduler starts the job, and it may crash after two.',
      step(s, e) {
        if (s.runs >= 4) return null
        const crash = e.type === 'crash'
        const rows = afterRun(way, s.rows, crash ? 2 : 3)
        const n = rows.length
        const seen = `A report now sees ${n} ${n === 1 ? 'order' : 'orders'}`
        return {
          state: { rows, runs: s.runs + 1, crashed: crash },
          note: `${crash ? 'The job crashed after the second order.' : 'The job ran to the end.'} ${
            right(rows)
              ? `${seen}, and that is right.`
              : n === 0
                ? 'A report sees nothing yet, and nothing wrong.'
                : `${seen}. The right number is 3.`
          }`,
        }
      },
      next: (s) => (s.runs === 0 ? { type: 'crash' } : s.runs < 3 ? { type: 'run' } : null),
    },
    {
      ask: (s) =>
        s.runs === 1 && s.crashed
          ? {
              text: 'The job starts again and runs to the end. How many orders are there then?',
              options: ['2', '3', '5', '6'],
              answer: String(afterRun(way, s.rows, 3).length),
              why:
                way === 'each' || way === 'append'
                  ? 'The two from the crash, and three more.'
                  : 'The second run gives the same day, whatever the first one left.',
            }
          : null,
      decides: (e) => e.type === 'run',
    },
  ),
)
export const dayTable = (name: string, rows: readonly number[]): TableData =>
  table(
    name,
    ['order_id', 'amount'],
    rows.map((o, i) => {
      const cells = [o, o * 10]
      return rows.indexOf(o) < i ? row(cells, 'failed', 'double') : row(cells)
    }),
    'no orders of this day yet',
  )

// ---------- 10: how much is read ----------

export type Reader = 'eager' | 'lazy'
export const READERS: readonly Reader[] = ['eager', 'lazy']
export const GROUPS = ['1 March', '2 March', '3 March', '4 March'] as const
const COLUMNS = 6
export interface ReadState {
  filter: boolean
  select: boolean
  ran: boolean
}
export type ReadEvent = { type: 'filter' | 'select' | 'run' }
export const readIn = (how: Reader, s: ReadState, group: number) =>
  how === 'eager' ? COLUMNS : s.filter && group !== 2 ? 0 : s.select ? 2 : COLUMNS
export const blocksRead = (how: Reader, s: ReadState) =>
  GROUPS.reduce((n, _, i) => n + readIn(how, s, i), 0)
export const readCode = (how: Reader, s: ReadState): string[] =>
  how === 'eager'
    ? [
        'df = pd.read_parquet(path)',
        ...(s.filter ? ['df = df[df["day"] == march_3]'] : []),
        ...(s.select ? ['df = df[["day", "amount"]]'] : []),
      ]
    : [
        'q = pl.scan_parquet(path)',
        ...(s.filter ? ['q = q.filter(', '    pl.col("day") == march_3)'] : []),
        ...(s.select ? ['q = q.select("day", "amount")'] : []),
        ...(s.ran ? ['df = q.collect()'] : []),
      ]
export const READS = each(READERS, (how): Machine<ReadState, ReadEvent> => ({
  initial: { filter: false, select: false, ran: how === 'eager' },
  intro:
    how === 'eager'
      ? 'read_parquet has loaded the whole file: 4 groups of rows with 6 columns, 24 blocks.'
      : 'scan_parquet has read no data yet. Add the steps, then run the query.',
  step(s, e) {
    if (e.type === 'run') {
      if (s.ran) return null
      const state = { ...s, ran: true }
      const n = blocksRead(how, state)
      return {
        state,
        note: `collect() runs the plan and reads ${n} of 24 blocks.${
          n === 24 ? ' Without a filter or a choice of columns, it needs them all.' : ''
        }`,
      }
    }
    if (s[e.type] || (how === 'lazy' && s.ran)) return null
    const state = { ...s, [e.type]: true }
    return {
      state,
      note:
        how === 'eager'
          ? 'The result gets smaller. But all 24 blocks were read and were in memory already.'
          : e.type === 'filter'
            ? 'Only a plan. The file stores the lowest and highest day of each group, so three groups can be skipped.'
            : 'Only a plan. Two of the six columns are enough.',
    }
  },
  next: (s) =>
    !s.filter && (how === 'eager' || !s.ran)
      ? { type: 'filter' }
      : !s.select && (how === 'eager' || !s.ran)
        ? { type: 'select' }
        : s.ran
          ? null
          : { type: 'run' },
}))

// ---------- 11: lanes ----------

export type Work = 'wait' | 'compute'
export type Lane = 'serial' | 'threads' | 'processes' | 'async'
export const LANES: Record<Lane, string> = {
  serial: 'One by one',
  threads: '4 threads',
  processes: '4 processes',
  async: 'async',
}
export const LANE_IDS = Object.keys(LANES) as Lane[]
export const laneSeconds = (work: Work, lane: Lane) =>
  lane === 'processes' || (work === 'wait' && lane !== 'serial') ? 1 : 4
export interface LaneState {
  t: number
}
export interface LaneEvent {
  type: 'tick'
}
/** Share of job `i` that is done after `t` seconds, in percent. */
export function progress(work: Work, lane: Lane, i: number, t: number): number {
  if (laneSeconds(work, lane) === 1) return t >= 1 ? 100 : 0
  // Threads take turns, so all jobs move slowly; the others work through one after the other.
  if (lane === 'threads') return t * 25
  return t > i ? 100 : 0
}
export const laneMachine = (work: Work, lane: Lane) => {
  const end = laneSeconds(work, lane)
  return predictOnce<LaneState, LaneEvent>(
    {
      initial: { t: 0 },
      intro: `Four jobs. Each ${work === 'wait' ? 'waits 1 second for a server' : 'keeps a processor core busy for 1 second'}. The machine has four cores.`,
      step(s) {
        if (s.t >= end) return null
        const t = s.t + 1
        const done = [0, 1, 2, 3].filter((i) => progress(work, lane, i, t) === 100).length
        return {
          state: { t },
          note:
            t < end
              ? lane === 'threads'
                ? 'The threads take turns, since only one runs Python code at a time. No job is done yet.'
                : `${done} of 4 jobs are done. ${lane === 'async' ? 'A task that computes does not hand over.' : 'The next one could not start before.'}`
              : `All four are done after ${t} ${t === 1 ? 'second' : 'seconds'}.${
                  lane === 'processes'
                    ? ' Starting the processes and copying the data comes on top.'
                    : ''
                }`,
        }
      },
      next: (s) => (s.t < end ? { type: 'tick' } : null),
    },
    {
      ask: (s) =>
        s.t === 0
          ? {
              text: 'How long do all four jobs take?',
              options: ['1 s', '2 s', '4 s'],
              answer: `${end} s`,
              why:
                end === 1
                  ? work === 'wait'
                    ? 'All four wait at the same time.'
                    : 'Each process has its own Python and its own core.'
                  : lane === 'serial'
                    ? 'Four times one second.'
                    : 'Python code runs in one thread at a time, so nothing is gained.',
            }
          : null,
      decides: (_, s) => s.t === end - 1,
    },
  )
}
