// The object tree of Unity Catalog and how a one-, two- or three-part table name becomes a full
// name. Checked against https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-name-resolution
// (missing parts come from the current catalog and schema; a CTE or temporary view of the same
// name would win for one-part names, which the model leaves out) and
// .../sql-ref-syntax-ddl-use-catalog (USE CATALOG resets the current schema to default).
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export const TREE = {
  main: {
    default: [],
    hr: [['staff', 'table']],
    sales: [
      ['orders', 'table'],
      ['landing', 'volume'],
    ],
  },
  dev: {
    default: [],
    sales: [['orders', 'table']],
  },
} as const satisfies Record<string, Record<string, readonly (readonly [string, string])[]>>

export type Catalog = keyof typeof TREE
export type Schema = 'default' | 'sales' | 'hr'
export const NAMES = ['orders', 'sales.orders', 'hr.staff', 'main.sales.orders'] as const
export type Name = (typeof NAMES)[number]

export interface NameState {
  catalog: Catalog
  schema: Schema
  name: Name
  /** 0 as typed, 1 full name, 2 catalog looked up, 3 schema, 4 table. */
  at: number
  found: boolean | null
}

export type NameEvent =
  | { type: 'name'; name: Name }
  | { type: 'catalog'; catalog: Catalog }
  | { type: 'schema'; schema: Schema }
  | { type: 'resolve' }

export function full(s: NameState): [string, string, string] {
  const p = s.name.split('.')
  const table = p[p.length - 1] ?? ''
  return [
    p.length === 3 ? (p[0] ?? '') : s.catalog,
    p.length > 1 ? (p[p.length - 2] ?? '') : s.schema,
    table,
  ]
}

const contents = (
  catalog: string,
  schema: string,
): readonly (readonly [string, string])[] | null => {
  const schemas = TREE[catalog as Catalog] as
    Record<string, readonly (readonly [string, string])[]> | undefined
  return schemas?.[schema] ?? null
}
export const hasSchema = (catalog: Catalog, schema: Schema) => contents(catalog, schema) !== null

export function target(s: NameState): string {
  const [c, sc, t] = full(s)
  return contents(c, sc)?.some(([n, kind]) => n === t && kind === 'table')
    ? `${c}.${sc}.${t}`
    : 'Not found'
}

function resolve(s: NameState): Outcome<NameState> | null {
  if (s.found !== null) return null
  const [c, sc, t] = full(s)
  const parts = s.name.split('.').length
  const to = (at: number, note: string, found: boolean | null = null) => ({
    state: { ...s, at, found },
    note,
  })
  if (s.at === 0)
    return to(
      1,
      parts === 3
        ? `${s.name} has three parts, so it is used as written.`
        : `${s.name} has ${parts === 1 ? 'one part' : 'two parts'}. The session fills in the ${parts === 1 ? 'catalog and schema' : 'catalog'}: ${c}.${sc}.${t}.`,
    )
  if (s.at === 1) return to(2, `In the metastore: catalog ${c}.`)
  if (s.at === 2)
    return contents(c, sc)
      ? to(3, `In catalog ${c}: schema ${sc}.`)
      : to(3, `Catalog ${c} has no schema ${sc}. TABLE_OR_VIEW_NOT_FOUND.`, false)
  return target(s) === 'Not found'
    ? to(4, `Schema ${c}.${sc} has no table ${t}. TABLE_OR_VIEW_NOT_FOUND.`, false)
    : to(4, `The query reads ${c}.${sc}.${t}.`, true)
}

function step(s: NameState, e: NameEvent): Outcome<NameState> | null {
  const again = (more: Partial<NameState>, note: string) => ({
    state: { ...s, ...more, at: 0, found: null },
    note,
  })
  switch (e.type) {
    case 'resolve':
      return resolve(s)
    case 'name':
      return e.name === s.name ? null : again({ name: e.name }, `The query now says ${e.name}.`)
    case 'catalog':
      return e.catalog === s.catalog && s.schema === 'default'
        ? null
        : again(
            { catalog: e.catalog, schema: 'default' },
            `USE CATALOG ${e.catalog}. This also sets the current schema back to default.`,
          )
    case 'schema':
      return e.schema === s.schema || !hasSchema(s.catalog, e.schema)
        ? null
        : again({ schema: e.schema }, `USE SCHEMA ${e.schema}.`)
  }
}

const RAW: Machine<NameState, NameEvent> = {
  initial: { catalog: 'main', schema: 'sales', name: 'orders', at: 0, found: null },
  intro: 'A query says SELECT * FROM orders. Press Forward to find the table it means.',
  step,
  next: (s) => (s.found === null ? { type: 'resolve' } : null),
}

export const MACHINE = predictOnce(RAW, {
  place: 'catalog',
  ask: (s) =>
    s.found === null
      ? {
          text: `In this session, which table does ${s.name} read?`,
          options: ['main.sales.orders', 'dev.sales.orders', 'main.hr.staff', 'Not found'],
          answer: target(s),
          why: 'Parts you leave out come from the current catalog and schema.',
        }
      : null,
  decides: (e, s) =>
    e.type === 'resolve' &&
    ((s.at === 3 && s.found === null) ||
      (s.at === 2 && !hasSchema(full(s)[0] as Catalog, full(s)[1] as Schema))),
})
