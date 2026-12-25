import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  CHECKS,
  code,
  currentLines,
  LOGIN,
  machine,
  matching,
  POLICIES,
  STATEMENT,
  type AccessState,
  type Setup,
} from './models/ds-access-path'
import {
  decidingLine,
  GROUPS,
  HBA,
  LOGINS,
  matches,
  POLICY,
  RIGHTS,
  SECRETS,
  TOKEN_CHECKS,
  TOKENS,
  VAULT,
  type Group,
  type GroupEvent,
  type GroupState,
  type HbaLogin,
  type Request,
  type TokenCase,
  type VaultEvent,
  type VaultState,
} from './models/ds-identity-views'
import { PredictOnce } from './predict-once'

function door(s: AccessState, i: number) {
  if (s.status === 'none' || s.at < i) return {}
  if (s.status === 'denied' && s.at === i) return { state: 'failed' as const, word: 'stopped here' }
  return { state: 'active' as const, word: 'passed' }
}

function Path({ setup, s, still }: { setup: Setup; s: AccessState; still: boolean }) {
  const login = LOGIN[setup.who]
  const statement = STATEMENT[setup.action]
  const policy = matching(setup)
  const request = (
    <Token
      id="request"
      rev={s.at}
      tone="cat-1"
      {...(s.status === 'denied'
        ? { state: 'failed' as const, word: 'denied' }
        : s.status === 'allowed'
          ? { state: 'new' as const, word: 'runs' }
          : {})}
    >
      {statement.sql}
    </Token>
  )
  const here = (i: number) => s.status !== 'none' && s.status !== 'allowed' && s.at === i && request
  const decided = s.at === 2 && s.status === 'allowed'
  return (
    <Scene still={still}>
      <Place name={setup.usual ? login.place : 'Unknown pod'} empty="request sent">
        {s.status === 'none' ? <Token id="idle">{statement.sql}</Token> : here(-1)}
      </Place>
      <Place name={CHECKS[0]} {...door(s, 0)}>
        <Token id="sources">lets in: office, airflow, metabase</Token>
        {here(0)}
      </Place>
      <Place name={CHECKS[1]} {...door(s, 1)}>
        {login.person ? (
          <Token
            id="account"
            rev={String(s.inLdap)}
            {...(!s.inLdap && { state: 'stale' as const, word: 'removed' })}
          >
            LDAP: person in {login.name}
          </Token>
        ) : (
          <Token id="account">service account {login.name}</Token>
        )}
        {here(1)}
      </Place>
      <Place name={CHECKS[2]} stack {...door(s, 2)}>
        {POLICIES.map((p, i) => (
          <Token
            key={i}
            id={`policy-${i}`}
            {...(decided && i === policy && { state: 'active' as const, word: 'matches' })}
          >
            {p.on}: {p.rights} → {p.to.join(', ')}
          </Token>
        ))}
        {s.ranger && (
          <Token id="extra" state="new" word={s.git ? 'also in Git' : 'not in Git'}>
            {statement.schema}: {statement.right} → {login.name}
          </Token>
        )}
        {here(2)}
      </Place>
      <Place name="StarRocks tables" kind="store" empty="not touched">
        {s.status === 'allowed' && request}
      </Place>
    </Scene>
  )
}

function Access({ setup, still }: { setup: Setup; still: boolean }) {
  const [m] = useState(() => machine(setup))
  const sim = useSim(m)
  const { s } = sim.state
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The rules, shortened"
            lines={code(setup, s)}
            current={currentLines(setup, s)}
          />
          <p className="viz__note">
            The network rule is an example. Each request opens a new connection here.
          </p>
        </>
      }
    >
      <Path setup={setup} s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Request"
        actions={[
          { label: s.tries === 0 ? 'Send it' : 'Send it again', event: { type: 'send' } },
          { label: 'Next check', event: { type: 'check' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Change the rules"
        actions={[
          {
            label: s.inLdap ? 'Remove the person from LDAP' : 'Add the person to LDAP',
            event: { type: 'ldap' },
          },
          { label: 'Grant it in the Ranger UI', event: { type: 'grant' } },
          { label: 'Merge the policy in Git', event: { type: 'merge' } },
          { label: 'Run the Git sync', event: { type: 'sync' } },
        ]}
      />
    </SimColumns>
  )
}

const WHO = [
  { value: 'analyst', label: 'Analyst' },
  { value: 'engineer', label: 'Data engineer' },
  { value: 'metabase', label: 'Metabase' },
  { value: 'dbt', label: 'dbt' },
] as const
const ACTIONS = [
  { value: 'read-rpt', label: 'Read rpt' },
  { value: 'read-marts', label: 'Read marts' },
  { value: 'write-marts', label: 'Write marts' },
] as const
const FROM = [
  { value: 'usual', label: 'Its usual place' },
  { value: 'unknown', label: 'An unknown pod' },
] as const

export default function DsAccessPath() {
  const [setup, setSetup] = useState<Setup>({ who: 'analyst', action: 'read-marts', usual: true })
  return (
    <VisualFrame id="ds-access-path">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Who"
              options={WHO}
              value={setup.who}
              onChange={(who) => setSetup({ ...setup, who })}
            />
            <Choice
              label="Statement"
              options={ACTIONS}
              value={setup.action}
              onChange={(action) => setSetup({ ...setup, action })}
            />
            <Choice
              label="Connects from"
              options={FROM}
              value={setup.usual ? 'usual' : 'unknown'}
              onChange={(from) => setSetup({ ...setup, usual: from === 'usual' })}
            />
          </div>
          <Access key={JSON.stringify(setup)} setup={setup} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: rights follow the groups, and add up. */
export function DsGroupRights() {
  const action = (s: GroupState, group: Group) => ({
    label: `${s.groups.includes(group) ? 'Leave' : 'Join'} ${group}`,
    event: { type: 'toggle' as const, group },
  })
  return (
    <MiniView<GroupState, GroupEvent>
      id="ds-group-rights"
      machine={GROUPS}
      label="Ana"
      actions={(s) => [action(s, 'data-engineers'), action(s, 'analysts')]}
    >
      {({ state: s }) => (
        <div className="boxes">
          <Place name="LDAP: groups of Ana" kind="store" empty="no group">
            {s.groups.map((g) => (
              <Token key={g} id={g}>
                {g}
              </Token>
            ))}
          </Place>
          <Place name="StarRocks lets Ana" stack empty="nothing">
            {s.groups.flatMap((g) =>
              RIGHTS[g].map((r) => (
                <Token key={r} id={r} from={g}>
                  {r}
                </Token>
              )),
            )}
          </Place>
        </div>
      )}
    </MiniView>
  )
}

const TOKEN_OPTIONS = (Object.keys(TOKENS) as TokenCase[]).map((value) => ({
  value,
  label: TOKENS[value].label,
}))

/** Learn step 2: which check catches which token. */
export function DsTokenChecks() {
  const [which, setWhich] = useState<TokenCase>('good')
  const t = TOKENS[which]
  return (
    <VisualFrame id="ds-token-checks">
      {({ reducedMotion }) => (
        <>
          <Choice label="Token" options={TOKEN_OPTIONS} value={which} onChange={setWhich} />
          <CodePanel label="The token, shortened" lines={t.lines} current={t.current} />
          <Scene still={reducedMotion}>
            <Place name="Airflow checks">
              {TOKEN_CHECKS.map((c) => (
                <Token
                  key={c}
                  id={c}
                  rev={String(c === t.bad)}
                  {...(c === t.bad
                    ? { state: 'failed' as const, word: 'wrong' }
                    : { word: 'fits' })}
                >
                  {c}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            <strong>{t.bad ? 'Rejected.' : 'Accepted.'}</strong> {t.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const options = <T extends string>(...values: T[]) =>
  values.map((value) => ({ value, label: value }))

/** Learn step 3: a policy allows only when every part of it matches. */
export function DsPolicyMatch() {
  const [r, setR] = useState<Request>({
    group: 'analysts',
    table: 'dim_customers',
    access: 'select',
  })
  const { parts, all } = matches(r)
  const misses = ['table', 'column', 'access', 'group'].filter((_, i) => !parts[i])
  return (
    <VisualFrame id="ds-policy-match">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Group"
              options={options('analysts', 'data-engineers')}
              value={r.group}
              onChange={(group) => setR({ ...r, group })}
            />
            <Choice
              label="Table in marts"
              options={options('dim_customers', 'fct_orders')}
              value={r.table}
              onChange={(table) => setR({ ...r, table })}
            />
            <Choice
              label="Statement"
              options={options('select', 'insert')}
              value={r.access}
              onChange={(access) => setR({ ...r, access })}
            />
          </div>
          <CodePanel
            label="The policy, shortened: marked lines match"
            lines={POLICY}
            current={parts.flatMap((ok, i) => (ok ? [i] : []))}
          />
          <p className="stepper__caption" aria-live="polite">
            {all ? (
              <>
                <strong>Allowed.</strong> Every part of the policy matches.
              </>
            ) : (
              <>
                <strong>Not allowed by this policy.</strong> No match: {misses.join(', ')}. The
                statement is denied unless another policy allows it.
              </>
            )}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: one Vault, but each namespace reads its own paths. */
export function DsSecretRoles() {
  return (
    <MiniView<VaultState, VaultEvent>
      id="ds-secret-roles"
      machine={VAULT}
      label="Do"
      actions={(s) => [
        { label: 'Ask for metabase/database', event: { type: 'ask', path: 'metabase' } },
        { label: 'Ask for starrocks/root', event: { type: 'ask', path: 'starrocks' } },
        {
          label: `Ask from ${s.ns === 'metabase' ? 'starrocks' : 'metabase'}`,
          event: { type: 'switch' },
        },
      ]}
    >
      {({ state: s }) => (
        <div className="boxes">
          <Place name="Vault" kind="store" stack>
            <Token id="v-metabase">{SECRETS.metabase}</Token>
            <Token id="v-starrocks">{SECRETS.starrocks}</Token>
          </Place>
          <Place name={`Namespace ${s.ns}`} empty="no Secret yet">
            {s.asked &&
              (s.asked === s.ns ? (
                <Token id="secret" from={`v-${s.ns}`} state="new" word="copied">
                  Secret {SECRETS[s.ns]}
                </Token>
              ) : (
                <Token id="refused" state="failed" word="permission denied">
                  {SECRETS[s.asked]}
                </Token>
              ))}
          </Place>
        </div>
      )}
    </MiniView>
  )
}

const HBA_OPTIONS = (Object.keys(LOGINS) as HbaLogin[]).map((value) => ({
  value,
  label: `${LOGINS[value].role} → ${LOGINS[value].db}`,
}))

/** Learn step 5: Postgres reads its rules from the top. */
export function DsPgHba() {
  const [login, setLogin] = useState<HbaLogin>('polaris')
  const [tls, setTls] = useState(true)
  const line = decidingLine(login, tls)
  const { role, db } = LOGINS[login]
  return (
    <VisualFrame id="ds-pg-hba">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Role → database"
              options={HBA_OPTIONS}
              value={login}
              onChange={setLogin}
            />
            <Toggle label="Uses TLS" pressed={tls} onChange={setTls} />
          </div>
          <CodePanel label="pg_hba.conf, shortened" lines={HBA} current={line} />
          <p className="stepper__caption" aria-live="polite">
            {line === 1 && (
              <>
                <strong>Rule 1 decides.</strong> Role and database have the same name, so Postgres
                asks for the password.
              </>
            )}
            {line === 2 && (
              <>
                <strong>Rule 2 decides.</strong> Rule 1 does not match, because the names differ.
                Rule 2 names exactly this role and database, so Postgres asks for the password.
              </>
            )}
            {line === 3 && (
              <>
                <strong>Rule 3 decides: rejected.</strong>{' '}
                {tls
                  ? `No line above lets ${role} into ${db}.`
                  : 'Both lines above are hostssl, and they match only connections with TLS.'}{' '}
                Postgres does not even ask for a password.
              </>
            )}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
