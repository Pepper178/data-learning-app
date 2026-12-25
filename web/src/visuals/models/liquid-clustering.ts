// A small model of liquid clustering: each file knows the smallest and largest value of a column,
// and a query skips a file whose range cannot hold the value it asks for. Rows, file size and
// values are example numbers.
//
// From the Databricks docs (https://docs.databricks.com/aws/en/delta/clustering): up to four keys;
// ALTER TABLE ... CLUSTER BY rewrites no data; a plain OPTIMIZE is incremental and does not rewrite
// files clustered with other keys, nor rows written before the table had keys; OPTIMIZE ... FULL
// reclusters both, and leaves files that already have the current keys; small writes are not
// clustered when written. Two keys are ordered along a Hilbert curve, as in open-source Delta Lake
// (https://github.com/delta-io/delta/blob/master/spark/src/main/scala/org/apache/spark/sql/delta/skipping/MultiDimClustering.scala).
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Column = 'order_date' | 'customer_id'
export type Keys = 'order_date' | 'customer_id' | 'both'

export interface Row {
  /** Day of March 2026. */
  d: number
  /** customer_id */
  c: number
}

export interface DataFile {
  id: number
  rows: readonly Row[]
  /** The keys this file was clustered by; null if it was never clustered. */
  by: Keys | null
  /** Written while the table had no keys. */
  noKeys?: boolean
}

export interface ClusterState {
  keys: Keys | null
  files: readonly DataFile[]
  nextId: number
  /** Files that left the table; VACUUM deletes them later. */
  removed: number
  alters: number
  /** A plain OPTIMIZE has run since the last ALTER. */
  tried: boolean
  inserted: boolean
  query: Column
}

export type ClusterEvent =
  | { type: 'alter'; keys: Keys | null }
  | { type: 'optimize'; full: boolean }
  | { type: 'insert' }
  | { type: 'query'; column: Column }

export const PER_FILE = 4
export const ASK: Record<Column, number> = { order_date: 2, customer_id: 3 }

export const KEY_LIST: Record<Keys, string> = {
  order_date: 'order_date',
  customer_id: 'customer_id',
  both: 'order_date, customer_id',
}

const value = (r: Row, column: Column) => (column === 'order_date' ? r.d : r.c)

export function range(file: DataFile, column: Column): [number, number] {
  const all = file.rows.map((r) => value(r, column))
  return [Math.min(...all), Math.max(...all)]
}

/** Data skipping: the file is read unless its min and max rule the value out. */
export function mayHold(file: DataFile, column: Column, wanted = ASK[column]): boolean {
  const [min, max] = range(file, column)
  return min <= wanted && wanted <= max
}

export const filesRead = (files: readonly DataFile[], column: Column) =>
  files.filter((f) => mayHold(f, column)).length

/** The position of a point along a Hilbert curve over an 8 by 8 grid. */
export function hilbert(x: number, y: number): number {
  let index = 0
  for (let s = 4; s > 0; s >>= 1) {
    const rx = x & s ? 1 : 0
    const ry = y & s ? 1 : 0
    index += s * s * ((3 * rx) ^ ry)
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x
        y = s - 1 - y
      }
      ;[x, y] = [y, x]
    }
  }
  return index
}

const order = (keys: Keys) => (a: Row, b: Row) => {
  if (keys === 'order_date') return a.d - b.d || a.c - b.c
  if (keys === 'customer_id') return a.c - b.c || a.d - b.d
  return hilbert(a.d - 1, a.c - 1) - hilbert(b.d - 1, b.c - 1)
}

/** One file per day, customers mixed: the order the rows arrived in. */
const day = (d: number): Row[] => [1, 3, 2, 4].map((c) => ({ d, c }))

/** The files a run of OPTIMIZE takes. */
export function toRewrite(s: ClusterState, full: boolean): readonly DataFile[] {
  if (s.keys === null) return []
  return s.files.filter((f) => (full ? f.by !== s.keys : f.by === null && !f.noKeys))
}

function rewrite(s: ClusterState, keys: Keys, taken: readonly DataFile[]) {
  const rows = taken.flatMap((f) => f.rows).sort(order(keys))
  const written: DataFile[] = []
  for (let i = 0; i < rows.length; i += PER_FILE)
    written.push({ id: s.nextId + written.length, rows: rows.slice(i, i + PER_FILE), by: keys })
  return {
    files: [...s.files.filter((f) => !taken.includes(f)), ...written],
    written,
  }
}

const names = (files: readonly DataFile[]) => files.map((f) => `f${f.id}`).join(', ')

export const readNote = (files: readonly DataFile[], column: Column) =>
  `WHERE ${column} = ${column === 'order_date' ? "'2026-03-02'" : '3'} reads ${filesRead(files, column)} of ${files.length} files.`

function step(s: ClusterState, event: ClusterEvent): Outcome<ClusterState> | null {
  switch (event.type) {
    case 'query':
      if (event.column === s.query) return null
      return {
        state: { ...s, query: event.column },
        note: `${readNote(s.files, event.column)} ${filesRead(s.files, event.column) === s.files.length ? 'No range rules a file out.' : 'The others are skipped by their min and max.'}`,
      }
    case 'alter': {
      if (event.keys === s.keys) return null
      const state = { ...s, keys: event.keys, alters: s.alters + 1, tried: false }
      return {
        state,
        note:
          event.keys === null
            ? 'CLUSTER BY NONE: the table has no keys now. No file was rewritten.'
            : `ALTER sets the keys to ${KEY_LIST[event.keys]}. No file was rewritten, so a query reads the same files as before.`,
      }
    }
    case 'optimize': {
      const keys = s.keys
      if (keys === null) return null
      const taken = toRewrite(s, event.full)
      const others = s.files.filter((f) => f.by !== keys && (f.by !== null || f.noKeys))
      const old = others.filter((f) => f.by !== null)
      const bare = others.filter((f) => f.by === null)
      const reasons = [
        ...(old.length > 0 ? [`${names(old)} are already clustered, by other keys`] : []),
        ...(bare.length > 0 ? [`${names(bare)} were written while the table had no keys`] : []),
      ]
      if (taken.length === 0) {
        if (event.full || others.length === 0 || s.tried) return null
        return {
          state: { ...s, tried: true },
          note: `Plain OPTIMIZE rewrites nothing: ${reasons.join('; ')}. OPTIMIZE FULL would regroup them.`,
        }
      }
      // FULL must do more than a plain run, or it is the same command.
      if (event.full && taken.length === toRewrite(s, false).length) return null
      const { files, written } = rewrite(s, keys, taken)
      const left = event.full ? [] : others
      return {
        state: {
          ...s,
          files,
          nextId: s.nextId + written.length,
          removed: s.removed + taken.length,
          tried: s.tried || !event.full,
        },
        note: `${event.full ? 'OPTIMIZE FULL' : 'OPTIMIZE'} regroups the rows of ${names(taken)} by ${KEY_LIST[keys]} into ${names(written)}.${left.length > 0 ? ` ${names(left)} keep the old layout.` : ''} ${readNote(files, s.query)}`,
      }
    }
    case 'insert': {
      if (s.inserted) return null
      const late: DataFile[] = [5, 6].map((d, i) => ({
        id: s.nextId + i,
        rows: day(d),
        by: null,
        ...(s.keys === null && { noKeys: true }),
      }))
      return {
        state: { ...s, files: [...s.files, ...late], nextId: s.nextId + 2, inserted: true },
        note: `Two days of new orders land in ${names(late)}. This small write is not clustered, so each file spans all customers.`,
      }
    }
  }
}

function next(s: ClusterState): ClusterEvent | null {
  if (s.keys === null) return null
  if (toRewrite(s, false).length > 0) return { type: 'optimize', full: false }
  if (s.files.some((f) => f.by !== s.keys)) return { type: 'optimize', full: s.tried }
  if (s.alters < 1)
    return { type: 'alter', keys: s.keys === 'order_date' ? 'customer_id' : 'order_date' }
  return s.inserted ? null : { type: 'insert' }
}

export const START: ClusterState = {
  keys: 'customer_id',
  files: [1, 2, 3, 4].map((d) => ({ id: d, rows: day(d), by: null })),
  nextId: 5,
  removed: 0,
  alters: 0,
  tried: false,
  inserted: false,
  query: 'customer_id',
}

export const CLUSTER: Machine<ClusterState, ClusterEvent> = {
  initial: START,
  intro: `The table was created with CLUSTER BY (customer_id). Each day was a small write, so no file is clustered yet. ${readNote(START.files, 'customer_id')}`,
  step,
  next,
}

export const MACHINE = predictOnce(CLUSTER, {
  // Asked at the first change of keys on a clustered table.
  ask: (s) => {
    const old = s.files.filter((f) => f.by !== null && f.by !== s.keys)
    if (s.keys === null || s.tried || old.length === 0 || toRewrite(s, false).length > 0)
      return null
    return {
      text: 'The keys changed. You now run a plain OPTIMIZE. What happens to the files clustered by the old key?',
      options: ['They are regrouped', 'They stay as they are', 'They are deleted'],
      answer: 'They stay as they are',
      why: 'A plain OPTIMIZE is incremental and leaves files with other keys. OPTIMIZE FULL regroups them.',
    }
  },
  decides: (e) => e.type === 'optimize',
})

/** The SQL of the last thing done, at most 34 columns a line. */
export function code(s: ClusterState, event: ClusterEvent | null): string[] {
  const query =
    s.query === 'order_date' ? ["WHERE order_date = '2026-03-02';"] : ['WHERE customer_id = 3;']
  const select = ['SELECT * FROM main.sales.orders', ...query]
  if (!event || event.type === 'query') return select
  if (event.type === 'insert') return ['INSERT INTO main.sales.orders', 'SELECT * FROM new_orders;']
  if (event.type === 'optimize') return [`OPTIMIZE main.sales.orders${event.full ? ' FULL' : ''};`]
  const head = 'ALTER TABLE main.sales.orders'
  if (event.keys === null) return [head, '  CLUSTER BY NONE;']
  if (event.keys === 'both')
    return [head, '  CLUSTER BY (order_date,', '              customer_id);']
  return [head, `  CLUSTER BY (${event.keys});`]
}
