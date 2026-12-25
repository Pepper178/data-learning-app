// Small views for "Identity, access and secrets". Checked against
// https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation (signature, issuer,
// audience, expiry), Apache Ranger's allow policies (every resource, the access type and the
// group must match), https://developer.hashicorp.com/vault/docs/auth/kubernetes and
// .../docs/concepts/policies (a role gives policies; a path without one is "permission denied")
// and https://www.postgresql.org/docs/current/auth-pg-hba-conf.html (the first matching line
// decides, with no fall-through; hostssl matches only TLS connections).
// Names, paths and tokens are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. Rights are the sum of the groups ----------

export type Group = 'analysts' | 'data-engineers'
export const RIGHTS: Record<Group, readonly string[]> = {
  analysts: ['read rpt', 'read cube'],
  'data-engineers': ['read all of warehouse'],
}
export interface GroupState {
  groups: readonly Group[]
}
export interface GroupEvent {
  type: 'toggle'
  group: Group
}
export const GROUPS: Machine<GroupState, GroupEvent> = {
  initial: { groups: ['analysts'] },
  intro:
    'Ana is an analyst and moves to the data engineering team today. Change the groups in LDAP and watch the rights in StarRocks.',
  step({ groups }, { group }) {
    const leaves = groups.includes(group)
    const next = leaves
      ? groups.filter((g) => g !== group)
      : (Object.keys(RIGHTS) as Group[]).filter((g) => g === group || groups.includes(g))
    return {
      state: { groups: next },
      note: leaves
        ? next.length === 0
          ? 'Ana has no group left. The login still works, but no policy matches, so every query is denied.'
          : `Ana leaves ${group}, and the rights of that group go with it. No policy was edited.`
        : next.length === 2
          ? 'Ana is now in both groups and has the rights of both. Policies only allow, so an old group that stays keeps its rights.'
          : `Ana joins ${group} and gets the rights of that group. No policy was edited.`,
    }
  },
  next: () => null,
}

// ---------- 2. What an app checks in a token ----------

export const TOKENS = {
  good: {
    label: 'As issued',
    lines: [
      '"iss": "https://data.example…",',
      '"aud": "airflow",',
      '"exp": 14:00,  # now 13:20',
      '"groups": ["analysts"]',
    ],
    current: [],
    bad: null,
    note: 'All four checks pass. Only now does Airflow read the groups and decide what this person may do.',
  },
  old: {
    label: 'From this morning',
    lines: [
      '"iss": "https://data.example…",',
      '"aud": "airflow",',
      '"exp": 09:00,  # now 13:20',
      '"groups": ["analysts"]',
    ],
    current: [2],
    bad: 'expiry',
    note: 'The token was real, but its time is over. The app rejects it and sends the browser to Keycloak for a new one.',
  },
  edited: {
    label: 'Groups edited',
    lines: [
      '"iss": "https://data.example…",',
      '"aud": "airflow",',
      '"exp": 14:00,  # now 13:20',
      '"groups": ["platform-admins"]',
    ],
    current: [3],
    bad: 'signature',
    note: 'Somebody changed the groups. The signature was made for the old text, and only Keycloak has the key to make a new one.',
  },
} as const
export type TokenCase = keyof typeof TOKENS
export const TOKEN_CHECKS = ['signature', 'issuer', 'audience', 'expiry'] as const

// ---------- 3. Every part of a policy must match ----------

export const POLICY = [
  '"table": ["dim_customers"],',
  '"column": ["*"],',
  '"accesses": ["select"],',
  '"groups": ["analysts"]',
] as const
export interface Request {
  group: Group
  table: 'dim_customers' | 'fct_orders'
  access: 'select' | 'insert'
}
export function matches(r: Request) {
  const parts = [r.table === 'dim_customers', true, r.access === 'select', r.group === 'analysts']
  return { parts, all: parts.every(Boolean) }
}

// ---------- 4. One Vault role per namespace ----------

export type Namespace = 'metabase' | 'starrocks'
export const SECRETS: Record<Namespace, string> = {
  metabase: 'metabase/database',
  starrocks: 'starrocks/root',
}
export interface VaultState {
  ns: Namespace
  asked: Namespace | null
}
export type VaultEvent = { type: 'ask'; path: Namespace } | { type: 'switch' }
export const VAULT: Machine<VaultState, VaultEvent> = {
  initial: { ns: 'metabase', asked: null },
  intro:
    'One Vault holds the secrets of all services. The SecretStore in namespace metabase logs in with the Vault role metabase.',
  step(s, e) {
    if (e.type === 'switch') {
      const ns = s.ns === 'metabase' ? 'starrocks' : 'metabase'
      return {
        state: { ns, asked: null },
        note: `Now the SecretStore in namespace ${ns} asks. It logs in with the Vault role ${ns}.`,
      }
    }
    return {
      state: { ...s, asked: e.path },
      note:
        e.path === s.ns
          ? `The policy of role ${s.ns} covers this path. The value is copied into a Kubernetes Secret in namespace ${s.ns}.`
          : `The policy of role ${s.ns} does not cover this path. Vault answers "permission denied", and no Secret is made.`,
    }
  },
  next: () => null,
}

// ---------- 5. The first matching line decides ----------

export const HBA = [
  '# type  database     user',
  'hostssl sameuser     all',
  'hostssl sample_olist raw_reader',
  'host    all          all  reject',
] as const
export const LOGINS = {
  polaris: { role: 'polaris', db: 'polaris' },
  reader: { role: 'raw_reader', db: 'sample_olist' },
  curious: { role: 'raw_reader', db: 'polaris' },
} as const
export type HbaLogin = keyof typeof LOGINS

/** Index in HBA of the line that decides. */
export function decidingLine(login: HbaLogin, tls: boolean): number {
  const { role, db } = LOGINS[login]
  if (tls && (role as string) === db) return 1
  if (tls && role === 'raw_reader' && db === 'sample_olist') return 2
  return 3
}
