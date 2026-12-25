// Small views for the Learn steps of the catalogs lesson. Checked against
// https://iceberg.apache.org/spec/ ("Schema Evolution", "Column Projection", format versions),
// https://iceberg.apache.org/docs/latest/evolution/ ("Correctness") and TableMetadataParser at
// apache-iceberg-1.12.0 (a reader refuses a format version it does not know).
import { startAt, type Machine } from '../kit/sim'
import { raceOf } from './iceberg-concurrent-commit'

// ---------- One table, two catalogs ----------

export interface Pointer {
  snapshot: number
  /** Loads of 100 rows each in that snapshot, by engine. */
  flink: number
  spark: number
}
export interface CatalogState {
  hive: Pointer
  rest: Pointer
  flink: 'hive' | 'rest'
  /** The newest snapshot id used in either catalog. */
  last: number
}
export type CatalogEvent = { type: 'flink' } | { type: 'spark' } | { type: 'move' }

const LOADED_BEFORE = 1000
const LOAD_ROWS = 100
export const rowsOf = (p: Pointer) => LOADED_BEFORE + (p.flink + p.spark) * LOAD_ROWS
const START: Pointer = { snapshot: 30, flink: 0, spark: 0 }

export const CATALOGS: Machine<CatalogState, CatalogEvent> = {
  initial: { hive: START, rest: START, flink: 'hive', last: 30 },
  intro:
    'payments was registered in a new REST catalog, and Spark uses it. Flink was forgotten: it still commits through Hive Metastore.',
  step: (s, event) => {
    if (event.type === 'move') {
      if (s.flink === 'rest') return null
      const lost = (s.hive.flink - s.rest.flink) * LOAD_ROWS
      return {
        state: { ...s, flink: 'rest' },
        note:
          'Flink now commits through REST. ' +
          (lost > 0
            ? `The ${lost} rows it committed through Hive Metastore do not come along: no snapshot in the REST catalog lists their files.`
            : 'It had committed nothing on its own, so nothing is missing.'),
      }
    }
    if (s.last >= 38) return null
    const catalog = event.type === 'flink' ? s.flink : 'rest'
    const last = s.last + 1
    const pointer = {
      ...s[catalog],
      snapshot: last,
      [event.type]: s[catalog][event.type] + 1,
    }
    return {
      state: { ...s, [catalog]: pointer, last },
      note: `${event.type === 'flink' ? 'Flink' : 'Spark'} adds ${LOAD_ROWS} rows to what its catalog shows and commits snapshot ${last} in ${catalog === 'hive' ? 'Hive Metastore' : 'the REST catalog'}. The commit succeeds.`,
    }
  },
  next: () => null,
}

// ---------- Two jobs on different files ----------

export const TWO_COMMITS = startAt(
  raceOf('compact', 'delete-other'),
  (['A', 'B', 'A', 'B'] as const).map((writer) => ({ type: 'advance' as const, writer })),
  'Job A joined the files of 5 Dec, and job B rewrote the file of 1 Dec. Both built their commit on snapshot 10. Let one of them ask first.',
)

// ---------- Format versions ----------

/** Example readers of one table: the newest format version each can read. */
export const READERS = [
  { name: 'Spark', reads: 3 },
  { name: 'Trino', reads: 3 },
  { name: 'Flink', reads: 2 },
  { name: 'Export script', reads: 1 },
] as const
export type Reader = (typeof READERS)[number]['name']

export const VERSIONS = [
  { version: 1, brings: 'appends and overwrites' },
  { version: 2, brings: 'delete files' },
  { version: 3, brings: 'deletion vectors' },
] as const

/** The readers in use that rule a format version out. */
export const blockers = (version: number, used: readonly Reader[]) =>
  READERS.filter((r) => used.includes(r.name) && r.reads < version).map((r) => r.name)

// ---------- Columns by id ----------

export interface Column {
  id: number
  name: string
}
export interface SchemaState {
  columns: readonly Column[]
  nextId: number
}
export type SchemaEvent = { type: 'swap' } | { type: 'drop' } | { type: 'add' }

/** Written before any change: the ids and names of that time, and one row. */
export const OLD_FILE = [
  { id: 1, name: 'customer_id', value: '7' },
  { id: 2, name: 'first_name', value: 'Silva' },
  { id: 3, name: 'last_name', value: 'Ana' },
  { id: 4, name: 'segment', value: 'b2b' },
] as const

export const byId = (c: Column) => OLD_FILE.find((f) => f.id === c.id)?.value ?? 'null'
export const byName = (c: Column) => OLD_FILE.find((f) => f.name === c.name)?.value ?? 'null'

const SWAPPED: Record<string, string> = { first_name: 'last_name', last_name: 'first_name' }

export const SCHEMA: Machine<SchemaState, SchemaEvent> = {
  initial: { columns: OLD_FILE.map(({ id, name }) => ({ id, name })), nextId: 5 },
  intro:
    'Customer 7 is Ana Silva, but the loader filled the two name columns the wrong way round. The schema can change; the old file never does.',
  step: (s, event) => {
    const has = (name: string) => s.columns.some((c) => c.name === name)
    switch (event.type) {
      case 'swap':
        if (s.columns.some((c) => c.id === 2 && c.name === 'last_name')) return null
        return {
          state: {
            ...s,
            columns: s.columns.map((c) => ({ ...c, name: SWAPPED[c.name] ?? c.name })),
          },
          note: 'Three renames, with a temporary name in between, swap the two names. Ids 2 and 3 stay with their values. Matching by name would still look for the old labels.',
        }
      case 'drop':
        if (!has('segment')) return null
        return {
          state: { ...s, columns: s.columns.filter((c) => c.name !== 'segment') },
          note: 'The column leaves the schema. Its values stay in the old file, but no query sees them.',
        }
      case 'add':
        if (has('segment')) return null
        return {
          state: {
            columns: [...s.columns, { id: s.nextId, name: 'segment' }],
            nextId: s.nextId + 1,
          },
          note: `A new column gets a new id: ${s.nextId}. The old file has no such id, so the value is null. By name, the dropped data would come back.`,
        }
    }
  },
  next: () => null,
}
