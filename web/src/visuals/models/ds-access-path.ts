// A SQL request to StarRocks passes three checks: the network (TLS on 9030), authentication
// (people against LDAP, services with their own account) and authorization (Ranger policies,
// allow-only: no matching policy means denied). Groups as in platform-infra.
export type Who = 'analyst' | 'engineer' | 'dbt' | 'metabase' | 'leaver'
export type Action = 'read-rpt' | 'read-marts' | 'write-marts'

export const CODE = [
  '-- StarRocks: people log in against LDAP',
  'CREATE SECURITY INTEGRATION ldap PROPERTIES (',
  '  "type" = "authentication_ldap_simple", ...);',
  '# Ranger policies in Git (allow only)',
  'cube, rpt   select          groups [analysts] users [metabase]',
  'warehouse   select          groups [data-engineers]',
  'warehouse   select, insert  users [dbt]',
  '# no matching policy = denied',
] as const

const AUTH_LINE = 1
const NO_MATCH = 7

export interface Check {
  text: string
  ok: boolean
  line: number
}

export interface AccessResult {
  sql: string
  checks: Check[]
  allowed: boolean
}

const SQL: Record<Action, string> = {
  'read-rpt': 'SELECT * FROM warehouse.rpt.rpt_sales_overview',
  'read-marts': 'SELECT * FROM warehouse.marts.fct_orders',
  'write-marts': 'INSERT INTO warehouse.marts.fct_orders ...',
}

function policyLine(who: Who, action: Action): number | null {
  const read = action !== 'write-marts'
  if (who === 'dbt') return 6
  if (who === 'engineer') return read ? 5 : null
  if (who === 'analyst' || who === 'metabase') return action === 'read-rpt' ? 4 : null
  return null
}

export function access(who: Who, action: Action): AccessResult {
  const checks: Check[] = [
    { text: 'TLS connection to starrocks-fe:9030 from the office network', ok: true, line: 0 },
  ]
  const sql = SQL[action]
  if (who === 'leaver') {
    checks.push({
      text: 'Login: the account was removed from LDAP, so the password check fails',
      ok: false,
      line: AUTH_LINE,
    })
    return { sql, checks, allowed: false }
  }
  checks.push({
    text:
      who === 'dbt' || who === 'metabase'
        ? `Login: service account ${who} with its own password`
        : 'Login: StarRocks checks the password against LDAP; groups come from the directory',
    ok: true,
    line: AUTH_LINE,
  })
  const line = policyLine(who, action)
  checks.push(
    line === null
      ? {
          text: 'Authorization: no Ranger policy allows this, so it is denied',
          ok: false,
          line: NO_MATCH,
        }
      : { text: 'Authorization: a Ranger policy allows it', ok: true, line },
  )
  return { sql, checks, allowed: line !== null }
}
