// Small views for the Learn steps of the catalogs lesson. Checked against
// https://iceberg.apache.org/spec/ ("Schema Evolution", "Column Projection", format versions),
// https://iceberg.apache.org/docs/latest/evolution/ ("Correctness") and TableMetadataParser at
// apache-iceberg-1.12.0 (a reader refuses a format version it does not know).
import { startAt, type Machine } from '../kit/sim'
import { raceOf } from './iceberg-concurrent-commit'

// ---------- One table, two catalogs ----------

export interface CatalogState {
  /** Orders in the snapshot each catalog points at. */
  rest: number
  jdbc: number
  trino: 'jdbc' | 'rest'
  read: number | null
}
export type CatalogEvent = { type: 'append' } | { type: 'query' } | { type: 'connect' }

export const CATALOGS: Machine<CatalogState, CatalogEvent> = {
  initial: { rest: 12, jdbc: 12, trino: 'jdbc', read: null },
  intro:
    'Someone registered orders in a second catalog for Trino. Today both catalogs point at snapshot 12.',
  step: (s, event) => {
    switch (event.type) {
      case 'append':
        if (s.rest >= 16) return null
        return {
          state: { ...s, rest: s.rest + 1, read: null },
          note: `Spark commits through the REST catalog, which moves its pointer to snapshot ${s.rest + 1}. Nobody tells the JDBC catalog.`,
        }
      case 'query': {
        if (s.read !== null) return null
        const read = s[s.trino]
        return {
          state: { ...s, read },
          note:
            `Trino asks its catalog and reads snapshot ${read}. ` +
            (read < s.rest
              ? `The table is at snapshot ${s.rest}, but nothing in the answer says so.`
              : 'That is the newest one.'),
        }
      }
      case 'connect':
        if (s.trino === 'rest') return null
        return {
          state: { ...s, trino: 'rest', read: null },
          note: 'Trino now uses the REST catalog as well. One table, one pointer.',
        }
    }
  },
  next: () => null,
}

// ---------- Two appends ----------

export const TWO_APPENDS = startAt(
  raceOf('append', 'append'),
  (['A', 'B', 'A', 'B'] as const).map((writer) => ({ type: 'advance' as const, writer })),
  'Two jobs have written their files, and both built their commit on snapshot 10. Let one of them ask first.',
)

// ---------- Format versions ----------

export const ENGINES = [
  { name: 'Spark, new library', reads: 3 },
  { name: 'Trino, new library', reads: 3 },
  { name: 'Reporting tool, old library', reads: 2 },
] as const

// ---------- Columns by id ----------

export interface Column {
  id: number
  name: string
}
export interface SchemaState {
  columns: readonly Column[]
  nextId: number
}
export type SchemaEvent = { type: 'rename' } | { type: 'drop' } | { type: 'add' }

/** Written before any change: the ids and names of that time, and one row. */
export const OLD_FILE = [
  { id: 1, name: 'order_id', value: '7' },
  { id: 2, name: 'amount', value: '19.90' },
  { id: 3, name: 'segment', value: 'b2b' },
] as const

export const byId = (c: Column) => OLD_FILE.find((f) => f.id === c.id)?.value ?? 'null'
export const byName = (c: Column) => OLD_FILE.find((f) => f.name === c.name)?.value ?? 'null'

export const SCHEMA: Machine<SchemaState, SchemaEvent> = {
  initial: { columns: OLD_FILE.map(({ id, name }) => ({ id, name })), nextId: 4 },
  intro:
    'One old data file, read with the current schema. Change the schema; the file never changes.',
  step: (s, event) => {
    const has = (name: string) => s.columns.some((c) => c.name === name)
    switch (event.type) {
      case 'rename':
        if (!has('amount')) return null
        return {
          state: {
            ...s,
            columns: s.columns.map((c) => (c.name === 'amount' ? { ...c, name: 'total' } : c)),
          },
          note: 'The column keeps id 2 and gets a new name. By id its value is still found. By name, the old file has no column total.',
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
