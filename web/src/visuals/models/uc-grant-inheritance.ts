// Single grants on catalog, schema or table, and the check that walks the path of a three-part
// name. Checked against https://docs.databricks.com/aws/en/data-governance/unity-catalog/manage-privileges/privileges
// and .../manage-privileges/inheritance: reading needs USE CATALOG, USE SCHEMA and SELECT; a
// grant on a catalog or schema covers everything inside it, now and later; grants add up,
// through any group; REVOKE removes a grant only where it was given.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Level = 'catalog' | 'schema' | 'table'
export type Privilege = 'USE CATALOG' | 'USE SCHEMA' | 'SELECT'
export type TableName = 'orders' | 'returns'
export type Grant = `${Privilege}@${Level}`

export const PRIVILEGES: readonly Privilege[] = ['USE CATALOG', 'USE SCHEMA', 'SELECT']
export const LEVELS: readonly Level[] = ['catalog', 'schema', 'table']
export const OBJECT: Record<Level, string> = {
  catalog: 'CATALOG main',
  schema: 'SCHEMA main.sales',
  table: 'TABLE main.sales.orders',
}
/** Where a privilege can be granted: its own kind of object, or a parent of it. */
export const allowed = (p: Privilege, l: Level) =>
  p === 'SELECT' || l === 'catalog' || (p === 'USE SCHEMA' && l === 'schema')

export interface GrantState {
  grants: readonly Grant[]
  /** Mai is a member of the group analysts. */
  member: boolean
  returnsExists: boolean
  target: TableName
  /** Checks done: 0 none, 1 groups, 2 USE CATALOG, 3 USE SCHEMA, 4 SELECT. */
  at: number
  result: 'allowed' | 'denied' | null
  last: { verb: 'GRANT' | 'REVOKE'; priv: Privilege; level: Level } | null
}

export type GrantEvent =
  | { type: 'grant'; priv: Privilege; level: Level }
  | { type: 'revoke'; priv: Privilege; level: Level }
  | { type: 'member' }
  | { type: 'create' }
  | { type: 'target'; table: TableName }
  | { type: 'walk' }

/** The grants of the group that cover this privilege for this table, from the top down. */
export function covering(s: GrantState, priv: Privilege, table: TableName): Level[] {
  const levels: Level[] =
    priv === 'USE CATALOG'
      ? ['catalog']
      : priv === 'USE SCHEMA'
        ? ['catalog', 'schema']
        : table === 'orders'
          ? ['catalog', 'schema', 'table']
          : ['catalog', 'schema']
  return s.member ? levels.filter((l) => s.grants.includes(`${priv}@${l}`)) : []
}

export const canRead = (s: GrantState, table: TableName) =>
  PRIVILEGES.every((p) => covering(s, p, table).length > 0)

/** The walk result is stale after any change. */
const changed = (s: GrantState): GrantState => ({ ...s, at: 0, result: null })

function walk(s: GrantState): Outcome<GrantState> | null {
  if (s.result) return null
  const name = `main.sales.${s.target}`
  if (s.at === 0)
    return {
      state: { ...s, at: 1 },
      note: s.member
        ? `Mai runs SELECT on ${name}. Unity Catalog looks up Mai and the groups Mai is in: analysts.`
        : `Mai runs SELECT on ${name}. Mai is in no group that holds grants here.`,
    }
  const priv = PRIVILEGES[s.at - 1]
  if (!priv) return null
  const at = s.at + 1
  const where = covering(s, priv, s.target)[0]
  if (!where)
    return {
      state: { ...s, at, result: 'denied' },
      note: s.member
        ? `${priv} for ${name}: no grant on this object or above it. The query is refused.`
        : `${priv} for ${name}: the grants are for analysts, and none of them is for Mai. The query is refused.`,
    }
  return {
    state: { ...s, at, result: at === 4 ? 'allowed' : null },
    note: `${priv}: found, from the grant on ${OBJECT[where]}.${at === 4 ? ' All three passed, so Mai reads the table.' : ''}`,
  }
}

function step(s: GrantState, e: GrantEvent): Outcome<GrantState> | null {
  switch (e.type) {
    case 'walk':
      return walk(s)
    case 'grant':
    case 'revoke': {
      if (!allowed(e.priv, e.level)) return null
      const g: Grant = `${e.priv}@${e.level}`
      const has = s.grants.includes(g)
      if (e.type === 'grant' && has) return null
      const verb = e.type === 'grant' ? 'GRANT' : 'REVOKE'
      const grants = e.type === 'grant' ? [...s.grants, g] : s.grants.filter((x) => x !== g)
      const other = LEVELS.filter((l) => l !== e.level && grants.includes(`${e.priv}@${l}`))[0]
      return {
        state: changed({ ...s, grants, last: { verb, priv: e.priv, level: e.level } }),
        note:
          e.type === 'grant'
            ? `${e.priv} granted on ${OBJECT[e.level]} to analysts.`
            : has
              ? `${e.priv} revoked on ${OBJECT[e.level]}.${other ? ` The grant on ${OBJECT[other]} stays.` : ''}`
              : `There was no ${e.priv} grant on ${OBJECT[e.level]}, so nothing changed.${other ? ` The one on ${OBJECT[other]} stays.` : ''}`,
      }
    }
    case 'member':
      return {
        state: changed({ ...s, member: !s.member }),
        note: s.member
          ? 'Mai leaves analysts. No grant changed, but none of them reaches Mai now.'
          : 'Mai joins analysts and gets what the group has.',
      }
    case 'create':
      return s.returnsExists
        ? null
        : {
            state: changed({ ...s, returnsExists: true, target: 'returns' }),
            note: 'A new table main.sales.returns. Nobody granted anything on it.',
          }
    case 'target':
      if (e.table === s.target || (e.table === 'returns' && !s.returnsExists)) return null
      return {
        state: changed({ ...s, target: e.table }),
        note: `The query now reads main.sales.${e.table}.`,
      }
  }
}

const RAW: Machine<GrantState, GrantEvent> = {
  initial: {
    grants: ['USE CATALOG@catalog', 'SELECT@table'],
    member: true,
    returnsExists: false,
    target: 'orders',
    at: 0,
    result: null,
    last: null,
  },
  intro: 'Two grants exist for the group analysts. Press Forward to check a query by Mai.',
  step,
  next: (s) => (s.result ? null : { type: 'walk' }),
}

export const MACHINE = predictOnce(RAW, {
  place: 'grants',
  ask: (s) =>
    s.result === null
      ? {
          text: `With these grants, can Mai read ${s.target}?`,
          options: ['Allowed', 'Refused'],
          answer: canRead(s, s.target) ? 'Allowed' : 'Refused',
          why: 'Each of the three checks needs a grant on the object or above it, held by Mai or a group of Mai.',
        }
      : null,
  decides: (e, s) => {
    const priv = PRIVILEGES[s.at - 1]
    if (e.type !== 'walk' || !priv) return false
    return s.at === 3 || covering(s, priv, s.target).length === 0
  },
})

export function code(s: GrantState): { lines: string[]; current: number } {
  const statement = (verb: 'GRANT' | 'REVOKE', priv: Privilege, level: Level) => [
    `${verb} ${priv}`,
    `  ON ${OBJECT[level]}`,
    `  ${verb === 'GRANT' ? 'TO' : 'FROM'} analysts;`,
  ]
  const lines = s.grants.flatMap((g) => {
    const [priv, level] = g.split('@') as [Privilege, Level]
    return statement('GRANT', priv, level)
  })
  const revoked = s.last?.verb === 'REVOKE' ? s.last : null
  if (revoked) lines.push(...statement('REVOKE', revoked.priv, revoked.level))
  const query = lines.length
  lines.push(`SELECT * FROM main.sales.${s.target};`)
  return { lines, current: s.at > 0 ? query : revoked ? query - 3 : query }
}
