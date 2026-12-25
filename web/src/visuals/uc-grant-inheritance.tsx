import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  allowed,
  code,
  covering,
  LEVELS,
  MACHINE,
  PRIVILEGES,
  type GrantState,
  type Level,
  type Privilege,
  type TableName,
} from './models/uc-grant-inheritance'
import {
  FLOW,
  TASKS,
  TWO,
  type FlowEvent,
  type FlowState,
  type Task,
  type TwoEvent,
  type TwoState,
} from './models/uc-grant-views'
import { PredictOnce } from './predict-once'

/** What the walk found at one level: the check of that level, once it was made. */
function checked(s: GrantState, index: number) {
  const priv = PRIVILEGES[index]
  if (!priv || s.at < index + 2) return null
  return covering(s, priv, s.target).length > 0
    ? ({ state: 'active', word: `${priv} ok` } as const)
    : ({ state: 'failed', word: `${priv} missing` } as const)
}

function GrantScene({ s, still }: { s: GrantState; still: boolean }) {
  const names = {
    catalog: 'catalog main',
    schema: 'schema main.sales',
    table: `table main.sales.${s.target}`,
  }
  return (
    <Scene still={still}>
      <Place name="Mai" kind="process">
        <Token id="member" rev={String(s.member)}>
          {s.member ? 'member of analysts' : 'in no group'}
        </Token>
      </Place>
      {LEVELS.map((level, i) => {
        const held = PRIVILEGES.filter(
          (p) =>
            s.grants.includes(`${p}@${level}`) && !(level === 'table' && s.target !== 'orders'),
        )
        return (
          <Place
            key={level}
            name={names[level]}
            kind="store"
            empty="no grant here"
            {...checked(s, i)}
          >
            {held.map((p) => (
              <Token key={p} id={`${p}@${level}`}>
                analysts: {p}
              </Token>
            ))}
          </Place>
        )
      })}
    </Scene>
  )
}

const LEVEL_OPTIONS = [
  { value: 'catalog', label: 'Catalog' },
  { value: 'schema', label: 'Schema' },
  { value: 'table', label: 'Table orders' },
] as const

export default function UcGrantInheritance() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const [priv, setPriv] = useState<Privilege>('USE SCHEMA')
  const [level, setLevel] = useState<Level>('schema')
  const sql = code(s)
  const fits = allowed(priv, level)
  return (
    <VisualFrame id="uc-grant-inheritance">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Privilege"
              options={PRIVILEGES.map((value) => ({ value, label: value }))}
              value={priv}
              onChange={setPriv}
            />
            <Choice label="On" options={LEVEL_OPTIONS} value={level} onChange={setLevel} />
          </div>
          <SimActions
            sim={sim}
            label="Admin"
            actions={[
              { label: 'GRANT', event: { type: 'grant', priv, level } },
              { label: 'REVOKE', event: { type: 'revoke', priv, level } },
              { label: 'Create table returns', event: { type: 'create' } },
              {
                label: s.member ? 'Remove Mai from analysts' : 'Add Mai to analysts',
                event: { type: 'member' },
              },
            ]}
          />
          {!fits && <p className="viz__note">{priv} cannot be granted that low.</p>}
          {s.returnsExists && (
            <Choice
              label="Mai reads"
              options={[
                { value: 'orders', label: 'orders' },
                { value: 'returns', label: 'returns' },
              ]}
              value={s.target}
              onChange={(table: TableName) => sim.send({ type: 'target', table })}
            />
          )}
          <SimColumns side={<CodePanel label="SQL" lines={sql.lines} current={sql.current} />}>
            <GrantScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: what each task needs, level by level. */
export function TaskNeeds() {
  const [id, setId] = useState<Task>('read')
  const t = TASKS[id]
  return (
    <VisualFrame id="grants-task-needs">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Lan wants to"
            options={(Object.keys(TASKS) as Task[]).map((value) => ({
              value,
              label: TASKS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            <Place name="Lan needs" stack>
              {t.needs.map(([object, priv]) => (
                <Token key={object} id={object} rev={priv} state="active" word={priv}>
                  on {object}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>{t.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a grant high up also covers what comes later. */
export function GrantFlow() {
  const sim = useSim(FLOW)
  const { granted, hr } = sim.state
  const cover = granted
    ? ({ state: 'active', word: 'SELECT' } as const)
    : ({ word: 'no SELECT' } as const)
  return (
    <VisualFrame id="grants-flow-down">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="main.sales" kind="store" stack>
                <Token id="orders" rev={String(granted)} {...cover}>
                  orders
                </Token>
              </Place>
              <Place name="main.hr" kind="store" stack empty="not created yet">
                {hr && (
                  <Token id="staff" rev={String(granted)} {...cover}>
                    staff
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<FlowState, FlowEvent>
            sim={sim}
            label="Admin"
            actions={[
              { label: 'GRANT on catalog main', event: { type: 'grant' } },
              { label: 'Create schema hr', event: { type: 'schema' } },
              { label: 'REVOKE on table orders', event: { type: 'revoke' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: access ends only when the last grant is gone. */
export function TwoGroups() {
  const sim = useSim(TWO)
  const s = sim.state
  const reads = s.analysts || s.auditors
  return (
    <VisualFrame id="grants-two-groups">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Grants on main.sales" kind="store" stack empty="no SELECT grant">
                {s.analysts && <Token id="analysts">analysts: SELECT</Token>}
                {s.auditors && <Token id="auditors">auditors: SELECT</Token>}
              </Place>
              <Place name="Rosa, in both groups" kind="process">
                <Token
                  id="rosa"
                  rev={String(reads)}
                  {...(reads
                    ? { state: 'active', word: 'can read' }
                    : { state: 'failed', word: 'refused' })}
                >
                  SELECT on orders
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<TwoState, TwoEvent>
            sim={sim}
            label="Admin"
            actions={[
              { label: 'REVOKE from analysts', event: { type: 'revoke', group: 'analysts' } },
              { label: 'REVOKE from auditors', event: { type: 'revoke', group: 'auditors' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
