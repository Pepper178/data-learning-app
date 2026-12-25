// One SQL statement to StarRocks passes three checks: the network, the login and the policies.
// Checked against platform-infra (groups, Ranger policies in Git, sync job),
// https://kubernetes.io/docs/concepts/services-networking/network-policies/ (what no rule allows
// is dropped once a policy selects the pod),
// https://docs.starrocks.io/docs/administration/user_privs/authentication/ldap_authentication/
// (the password is checked against LDAP when a client connects) and
// https://docs.starrocks.io/docs/administration/user_privs/authorization/ranger_plugin/ (policies
// decide; the FE fetches them every 30 s).
//
// Simplified on purpose:
// - The network policy is an example, and every request opens a new connection.
// - Rights are shown per schema; real policies also name tables and columns.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export type Who = 'analyst' | 'engineer' | 'metabase' | 'dbt'
export type Action = 'read-rpt' | 'read-marts' | 'write-marts'
export interface Setup {
  who: Who
  action: Action
  /** False: the same login, tried from a pod that no rule knows. */
  usual: boolean
}

/** The name the policies use, and where this login normally comes from. */
export const LOGIN: Record<Who, { name: string; person: boolean; place: string }> = {
  analyst: { name: 'analysts', person: true, place: 'Laptop in the office' },
  engineer: { name: 'data-engineers', person: true, place: 'Laptop in the office' },
  metabase: { name: 'metabase', person: false, place: 'Pod in metabase' },
  dbt: { name: 'dbt', person: false, place: 'Pod in airflow' },
}
export const STATEMENT: Record<Action, { sql: string; schema: string; right: string }> = {
  'read-rpt': { sql: 'SELECT … FROM rpt.rpt_sales_overview', schema: 'rpt', right: 'select' },
  'read-marts': { sql: 'SELECT … FROM marts.fct_orders', schema: 'marts', right: 'select' },
  'write-marts': { sql: 'INSERT INTO marts.fct_orders …', schema: 'marts', right: 'insert' },
}

/** The policies in Git: allow only. `line` is where each starts in the code panel. */
export const POLICIES = [
  { on: 'cube, rpt', rights: 'select', to: ['analysts', 'metabase'], line: 5 },
  { on: 'warehouse', rights: 'select', to: ['data-engineers'], line: 7 },
  { on: 'warehouse', rights: 'select, insert', to: ['dbt'], line: 9 },
] as const

export function matching({ who, action }: Setup): number {
  const { schema, right } = STATEMENT[action]
  return POLICIES.findIndex(
    (p) =>
      (p.to as readonly string[]).includes(LOGIN[who].name) &&
      p.rights.includes(right) &&
      (p.on === 'warehouse' || p.on.includes(schema)),
  )
}

export const CHECKS = ['Network policy', 'Login', 'Ranger policies'] as const
export interface AccessState {
  /** The request: before it is sent, at one of the checks, or finished. */
  status: 'none' | 'running' | 'allowed' | 'denied'
  /** The last check that looked at it; -1 before the first. */
  at: number
  inLdap: boolean
  /** An extra policy that allows this request: in Ranger, and in Git. */
  ranger: boolean
  git: boolean
  /** Finished requests, counted up to 3. */
  tries: number
}
export interface AccessEvent {
  type: 'send' | 'check' | 'ldap' | 'grant' | 'merge' | 'sync'
}

function base(setup: Setup): Machine<AccessState, AccessEvent> {
  const { name, person, place } = LOGIN[setup.who]
  const { schema, right } = STATEMENT[setup.action]
  const policy = matching(setup)
  const from = setup.usual ? place : 'An unknown pod'

  function check(s: AccessState) {
    const at = s.at + 1
    const deny = (note: string) => ({
      state: { ...s, at, status: 'denied' as const, tries: Math.min(3, s.tries + 1) },
      note,
    })
    if (at === 0)
      return setup.usual
        ? {
            state: { ...s, at },
            note: `Network: this source is on the list, so the connection to port 9030 opens. TLS encrypts it.`,
          }
        : deny(
            'Network: no rule allows this pod, so its packets are dropped. Even a correct password would not help: nobody asks for it.',
          )
    if (at === 1) {
      if (!person)
        return {
          state: { ...s, at },
          note: `Login: ${name} is a service account with a password of its own. It is correct.`,
        }
      return s.inLdap
        ? {
            state: { ...s, at },
            note: `Login: StarRocks checks the password against LDAP. It is correct, and the person is in the group ${name}.`,
          }
        : deny(
            'Login: the person is no longer in LDAP, so the password check fails. No policy is even looked at.',
          )
    }
    if (policy < 0 && !s.ranger)
      return deny(
        `Ranger: no policy gives ${name} ${right} on ${schema}. There is no rule that forbids it either: no match is enough to deny.`,
      )
    return {
      state: { ...s, at, status: 'allowed' as const, tries: Math.min(3, s.tries + 1) },
      note: `Ranger: a policy gives ${name} ${right} on ${policy < 0 ? schema : POLICIES[policy]?.on}. The statement runs.`,
    }
  }

  return {
    initial: { status: 'none', at: -1, inLdap: true, ranger: false, git: false, tries: 0 },
    intro: `${from} wants to run a statement as ${person ? `a member of ${name}` : name}. Three checks are in the way. Press Forward to send it.`,
    step(s, e) {
      const running = s.status === 'running'
      switch (e.type) {
        case 'send':
          if (running) return null
          return {
            state: { ...s, status: 'running', at: -1 },
            note: `The request is on its way: ${STATEMENT[setup.action].sql}`,
          }
        case 'check':
          return running ? check(s) : null
        case 'ldap':
          if (!person) return null
          return {
            state: { ...s, inLdap: !s.inLdap },
            note: !s.inLdap
              ? `The person is in LDAP again, in the group ${name}.`
              : running && s.at >= 1
                ? 'Removed from LDAP. The login of this request has already passed, so the open session goes on. The next login fails.'
                : 'Removed from LDAP. The policies did not change, but the next login fails.',
          }
        case 'grant':
          if (policy >= 0 || s.ranger) return null
          return {
            state: { ...s, ranger: true },
            note: `An admin adds a policy in the Ranger UI: ${right} on ${schema} for ${name}. StarRocks fetches it within about 30 s. Git knows nothing about it.`,
          }
        case 'merge':
          if (policy >= 0 || s.git) return null
          return {
            state: { ...s, git: true },
            note: `A pull request with the policy is reviewed and merged. ${s.ranger ? 'Ranger already has it from the UI, and now the next sync keeps it.' : 'Ranger gets it at the next sync.'}`,
          }
        case 'sync':
          return {
            state: { ...s, ranger: s.git },
            note:
              s.ranger === s.git
                ? 'The sync job runs. Ranger and Git already say the same, so nothing changes.'
                : s.git
                  ? 'The sync job copies the new policy from Git to Ranger. It will still be there after the next sync.'
                  : 'The sync job finds a policy that is not in Git and deletes it.',
          }
      }
    },
    next(s) {
      if (s.status === 'running') return { type: 'check' }
      if (s.tries === 0) return { type: 'send' }
      if (s.tries === 1) {
        if (s.status !== 'denied' || s.at !== 2) return null
        return { type: s.ranger ? 'send' : 'grant' }
      }
      if (s.tries === 2) return { type: s.ranger && !s.git ? 'sync' : 'send' }
      return null
    },
  }
}

const RESULTS = ['Stopped by the network', 'Stopped at the login', 'Stopped by Ranger', 'It runs']

export function machine(setup: Setup) {
  const m = base(setup)
  const ask = (s: AccessState): Ask | null => {
    if (s.status !== 'running' || s.tries > 0) return null
    let end = s
    while (end.status === 'running') {
      const out = m.step(end, { type: 'check' })
      if (!out) break
      end = out.state
    }
    return {
      text: 'what will happen to this request?',
      options: RESULTS,
      answer: (end.status === 'allowed' ? RESULTS[3] : RESULTS[end.at]) ?? '',
      why:
        end.status === 'allowed'
          ? 'It passes all three checks.'
          : end.at === 0
            ? 'The network check comes first, before any password.'
            : end.at === 1
              ? 'Only people in LDAP can log in.'
              : 'The login is fine, but no policy allows this statement.',
    }
  }
  return predictOnce(m, {
    ask,
    decides: (e, s) => e.type === 'check' && m.step(s, e)?.state.status !== 'running',
    place: 'platform',
  })
}

export const code = (setup: Setup, s: AccessState): string[] => [
  '# NetworkPolicy, example',
  'from: office, airflow, metabase',
  '-- StarRocks: people use LDAP',
  'CREATE SECURITY INTEGRATION ldap …',
  '# Ranger policies, shortened',
  ...POLICIES.flatMap((p) => [`${p.on}: ${p.rights}`, `  to ${p.to.join(', ')}`]),
  ...(s.ranger
    ? [
        `${STATEMENT[setup.action].schema}: ${STATEMENT[setup.action].right}`,
        `  to ${LOGIN[setup.who].name}${s.git ? '' : ' # not in Git'}`,
      ]
    : []),
  '# no match: denied',
]
export function currentLines(setup: Setup, s: AccessState): number[] {
  if (s.at < 0) return []
  if (s.at === 0) return [1]
  if (s.at === 1) return LOGIN[setup.who].person ? [2, 3] : []
  if (s.status === 'denied') return [code(setup, s).length - 1]
  const own = POLICIES[matching(setup)]?.line
  // The extra policy that allowed the request may have been deleted since.
  if (own === undefined && !s.ranger) return []
  const line = own ?? 11
  return [line, line + 1]
}
