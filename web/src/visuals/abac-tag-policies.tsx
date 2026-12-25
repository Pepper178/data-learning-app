import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { CheckList, Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  MACHINE,
  result,
  WORD,
  type AbacState,
  type Reader,
  type Table,
} from './models/abac-tag-policies'
import { BOTH, WHO, type BothEvent, type BothState, type Who } from './models/abac-views'
import { PredictOnce } from './predict-once'

function TableToken({ s, table }: { s: AbacState; table: Table }) {
  const r = result(s, table)
  return (
    <Token
      id={table}
      rev={`${s.tags[table]}${r}`}
      state={r === 'error' ? 'failed' : r === 'raw' ? 'idle' : 'active'}
      word={WORD[r]}
    >
      {table}.email, {s.tags[table] ? 'tag pii' : 'no tag'}
    </Token>
  )
}

function AbacScene({ s, still }: { s: AbacState; still: boolean }) {
  return (
    <Scene still={still}>
      <Place name="Policies" kind="store" stack empty="none">
        {s.catalog && <Token id="catalog">mask_pii on catalog main: ***</Token>}
        {s.schema && <Token id="schema">hash_pii on schema main.crm: hash</Token>}
      </Place>
      <Place name="main.crm" kind="store" stack>
        <TableToken s={s} table="customers" />
        {s.signups && <TableToken s={s} table="signups" />}
      </Place>
      <Place name="main.hr" kind="store" stack>
        <TableToken s={s} table="staff" />
      </Place>
    </Scene>
  )
}

export default function AbacTagPolicies() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="abac-tag-policies">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Reader"
              options={[
                { value: 'analyst', label: 'Analyst' },
                { value: 'admin', label: 'Admin' },
              ]}
              value={s.reader}
              onChange={(reader: Reader) => sim.send({ type: 'reader', reader })}
            />
          </div>
          <SimColumns side={<CodePanel label="SQL" lines={code(s)} />}>
            <AbacScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Admin"
              actions={[
                {
                  label: s.catalog ? 'Drop catalog policy' : 'Add catalog policy',
                  event: { type: 'policy', policy: 'catalog' },
                },
                {
                  label: s.schema ? 'Drop schema policy' : 'Add schema policy',
                  event: { type: 'policy', policy: 'schema' },
                },
                { label: 'Create table signups', event: { type: 'create' } },
                {
                  label: s.tags.signups ? 'Untag signups' : 'Tag signups',
                  event: { type: 'tag', table: 'signups' },
                },
                {
                  label: s.tags.customers ? 'Untag customers' : 'Tag customers',
                  event: { type: 'tag', table: 'customers' },
                },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: who a policy applies to. */
export function PolicyReaders() {
  const [who, setWho] = useState<Who>('analyst')
  const w = WHO[who]
  return (
    <VisualFrame id="abac-policy-readers">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Reader"
            options={(Object.keys(WHO) as Who[]).map((value) => ({
              value,
              label: WHO[value].label,
            }))}
            value={who}
            onChange={setWho}
          />
          <Scene still={reducedMotion}>
            <Place name="TO account users EXCEPT admins" kind="process">
              <Token
                id="value"
                rev={who}
                state={w.admin ? 'idle' : 'active'}
                word={w.admin ? 'kim@x.io' : '***'}
              >
                {w.label} reads email
              </Token>
            </Place>
          </Scene>
          <Say>{w.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

const NEEDS = ['MANAGE on main.crm', 'EXECUTE on email_m'] as const

/** Learn step 2: what it takes to create a policy. */
export function PolicyRights() {
  const [has, setHas] = useState<ReadonlySet<(typeof NEEDS)[number]>>(new Set([NEEDS[1]]))
  const gone = NEEDS.filter((n) => !has.has(n))
  return (
    <VisualFrame id="abac-policy-rights">
      {({ reducedMotion }) => (
        <>
          <CheckList label="Lan has" options={NEEDS} value={has} onChange={setHas} />
          <Scene still={reducedMotion}>
            <Place name="CREATE POLICY ... ON SCHEMA main.crm" kind="process">
              <Token
                id="run"
                rev={gone.join()}
                state={gone.length ? 'failed' : 'new'}
                word={gone.length ? 'refused' : 'created'}
              >
                mask_pii
              </Token>
            </Place>
          </Scene>
          <Say>
            {gone.length
              ? `Still needed: ${gone.join(' and ')}. Owning the schema also counts as MANAGE.`
              : 'Both are there. Tagging the columns is a separate permission.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a mask by hand and a policy on the same column. */
export function HandAndPolicy() {
  const sim = useSim(BOTH)
  const { hand, policy } = sim.state
  const blocked = hand && policy
  return (
    <VisualFrame id="abac-hand-and-policy">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="On customers.email" kind="store" stack empty="no mask">
                {hand && <Token id="hand">set by hand: name_m</Token>}
                {policy && <Token id="policy">from policy: email_m</Token>}
              </Place>
              <Place name="SELECT email" kind="process">
                <Token
                  id="query"
                  rev={`${hand}${policy}`}
                  state={blocked ? 'failed' : 'active'}
                  word={blocked ? 'blocked' : hand || policy ? 'masked' : 'kim@x.io'}
                >
                  analyst
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<BothState, BothEvent>
            sim={sim}
            label="Admin"
            actions={[
              { label: 'SET MASK by hand', event: { type: 'hand' } },
              { label: 'Add the ABAC policy', event: { type: 'policy' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
