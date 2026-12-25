// ABAC column mask policies that match a governed tag, inherited from catalog and schema.
// Checked against https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/core-concepts
// (a policy covers every securable in its scope; column tags are not inherited; TO and EXCEPT),
// .../abac/policy-evaluation (only one distinct mask may apply to a user and column, otherwise
// access is blocked: COLUMN_MASKS_FEATURE_NOT_SUPPORTED.MULTIPLE_MASKS) and .../abac/requirements
// (policies with the same function and arguments do not conflict). Values are examples.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Table = 'customers' | 'signups' | 'staff'
export type Policy = 'catalog' | 'schema'
export type Reader = 'analyst' | 'admin'

export const SCHEMA: Record<Table, 'crm' | 'hr'> = { customers: 'crm', signups: 'crm', staff: 'hr' }

export interface AbacState {
  reader: Reader
  /** Which email columns carry the tag pii. */
  tags: Record<Table, boolean>
  /** main.crm.signups has been created. */
  signups: boolean
  /** mask_pii on catalog main: function email_m. */
  catalog: boolean
  /** hash_pii on schema main.crm: function hash_f. */
  schema: boolean
}

export type AbacEvent =
  | { type: 'reader'; reader: Reader }
  | { type: 'tag'; table: Table }
  | { type: 'create' }
  | { type: 'policy'; policy: Policy }

export type Result = 'raw' | 'stars' | 'hash' | 'error'

export function matching(s: AbacState, table: Table): Policy[] {
  if (!s.tags[table]) return []
  const out: Policy[] = []
  if (s.catalog && s.reader !== 'admin') out.push('catalog')
  if (s.schema && SCHEMA[table] === 'crm' && s.reader === 'analyst') out.push('schema')
  return out
}

export function result(s: AbacState, table: Table): Result {
  const m = matching(s, table)
  if (m.length > 1) return 'error'
  return m[0] === 'catalog' ? 'stars' : m[0] === 'schema' ? 'hash' : 'raw'
}

export const WORD: Record<Result, string> = {
  raw: 'kim@x.io',
  stars: '***',
  hash: '9f2c (hash)',
  error: 'query blocked',
}

function step(s: AbacState, e: AbacEvent): Outcome<AbacState> | null {
  switch (e.type) {
    case 'reader':
      return e.reader === s.reader
        ? null
        : {
            state: { ...s, reader: e.reader },
            note: `Now ${e.reader === 'admin' ? 'a member of admins' : 'an analyst'} reads. The same policies are checked for this person.`,
          }
    case 'create':
      return s.signups
        ? null
        : {
            state: { ...s, signups: true },
            note: 'A new table main.crm.signups with an email column. A new column has no tag, so no policy matches it yet.',
          }
    case 'tag': {
      if (e.table === 'signups' && !s.signups) return null
      const state = { ...s, tags: { ...s.tags, [e.table]: !s.tags[e.table] } }
      const r = result(state, e.table)
      return {
        state,
        note: `${state.tags[e.table] ? 'Tag pii set on' : 'Tag pii removed from'} ${e.table}.email. A query by this reader now ${r === 'error' ? 'is blocked' : `shows ${WORD[r]}`}.`,
      }
    }
    case 'policy': {
      const on = !s[e.policy]
      const state = { ...s, [e.policy]: on }
      const name = e.policy === 'catalog' ? 'mask_pii on catalog main' : 'hash_pii on main.crm'
      const bad = (['customers', 'signups'] as const).some(
        (t) => (t === 'customers' || state.signups) && result(state, t) === 'error',
      )
      return {
        state,
        note: `${on ? 'CREATE' : 'DROP'} POLICY ${name}.${
          bad
            ? ' Two different masks now match one column for this reader, so Databricks blocks the query with MULTIPLE_MASKS.'
            : on
              ? ' It covers every column tagged pii below it, without touching the tables.'
              : ''
        }`,
      }
    }
  }
}

function next(s: AbacState): AbacEvent | null {
  if (!s.tags.customers) return { type: 'tag', table: 'customers' }
  if (!s.catalog) return { type: 'policy', policy: 'catalog' }
  if (!s.signups) return { type: 'create' }
  if (!s.tags.signups) return { type: 'tag', table: 'signups' }
  if (!s.schema) return { type: 'policy', policy: 'schema' }
  return null
}

const RAW: Machine<AbacState, AbacEvent> = {
  initial: {
    reader: 'analyst',
    tags: { customers: false, signups: false, staff: true },
    signups: false,
    catalog: false,
    schema: false,
  },
  intro:
    'Catalog main has two schemas. Only hr.staff.email is tagged pii, and there is no policy. Press Forward.',
  step,
  next,
}

export const MACHINE = predictOnce(RAW, {
  place: 'catalog',
  ask: (s) =>
    s.reader === 'analyst' && s.catalog && !s.schema && s.tags.customers
      ? {
          text: 'A second policy on main.crm masks pii with a hash for analysts. What does an analyst then get from customers?',
          options: ['***', 'A hash', 'An error'],
          answer: 'An error',
          why: 'A policy lower down does not override one above. Two distinct masks on one column block the query.',
        }
      : null,
  decides: (e, s) => e.type === 'policy' && e.policy === 'schema' && !s.schema,
})

export function code(s: AbacState): string[] {
  const policy = (name: string, on: string, fn: string, to: string[]) => [
    `CREATE POLICY ${name}`,
    `ON ${on}`,
    `COLUMN MASK ${fn}`,
    ...to,
    'FOR TABLES',
    "MATCH COLUMNS has_tag('pii')",
    '  AS c ON COLUMN c;',
  ]
  const lines = [
    ...(s.catalog
      ? policy('mask_pii', 'CATALOG main', 'email_m', ['TO `account users`', 'EXCEPT `admins`'])
      : []),
    ...(s.schema ? policy('hash_pii', 'SCHEMA main.crm', 'hash_f', ['TO `analysts`']) : []),
  ]
  return lines.length > 0 ? lines : ['-- no policy yet']
}
