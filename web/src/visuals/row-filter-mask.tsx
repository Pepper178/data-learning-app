import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  evaluate,
  evaluated,
  GROUP,
  MACHINE,
  ROWS,
  type FilterState,
  type Reader,
} from './models/row-filter-mask'
import {
  CARDS,
  maskCard,
  PER_TABLE,
  TICKETS,
  USERS,
  type TablesEvent,
  type TablesState,
  type User,
} from './models/row-filter-views'
import { PredictOnce } from './predict-once'

const READERS = (Object.keys(GROUP) as Reader[]).map((value) => ({ value, label: GROUP[value] }))

function FilterScene({ s, still }: { s: FilterState; still: boolean }) {
  const now = s.done > 0 ? evaluate(s, s.done - 1) : null
  const out = evaluated(s).filter((r) => r.keep)
  return (
    <Scene still={still}>
      <Place name="customers, as stored" kind="store" stack>
        {ROWS.map((r, i) => (
          <Token
            key={r.id}
            id={`row${r.id}`}
            {...(now?.id === r.id
              ? { state: 'active', word: 'checked' }
              : i < s.done
                ? { word: 'done' }
                : {})}
          >
            {r.id} {r.email} {r.region}
          </Token>
        ))}
      </Place>
      <Place name="Functions, for this row" kind="process" stack empty="no query yet">
        {now && s.filter && (
          <Token
            id="filter"
            rev={s.done}
            from={`row${now.id}`}
            {...(now.keep ? { state: 'active', word: 'true' } : { state: 'failed', word: 'false' })}
          >
            region_f('{now.region}')
          </Token>
        )}
        {now && s.mask && now.keep && (
          <Token id="mask" rev={s.done} state="active" word={`returns ${now.email}`}>
            email_m(email)
          </Token>
        )}
        {now && !s.filter && !s.mask && <span className="box__empty">none bound</span>}
      </Place>
      <Place name={`Result for ${GROUP[s.reader]}`} stack empty="no rows">
        {out.map((r) => (
          <Token
            key={r.id}
            id={`out${r.id}`}
            from={`row${r.id}`}
            {...(now?.id === r.id && { state: 'new' })}
          >
            {r.id} {r.email} {r.region}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function RowFilterMask() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="row-filter-mask">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Reader's group"
              options={READERS}
              value={s.reader}
              onChange={(reader) => sim.send({ type: 'reader', reader })}
            />
          </div>
          <SimColumns side={<CodePanel label="SQL" lines={code(s)} />}>
            <FilterScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Admin"
              actions={[
                {
                  label: s.filter ? 'DROP ROW FILTER' : 'SET ROW FILTER',
                  event: { type: 'filter' },
                },
                { label: s.mask ? 'DROP MASK' : 'SET MASK', event: { type: 'mask' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: a filter that compares each row with the user. */
export function OwnTickets() {
  const [user, setUser] = useState<User>('lan@x.io')
  return (
    <VisualFrame id="filters-own-rows">
      {() => (
        <>
          <Choice
            label="Query run by"
            options={USERS.map((value) => ({ value, label: value }))}
            value={user}
            onChange={setUser}
          />
          <Rows
            head={['ticket', 'owner', 'filter says']}
            rows={TICKETS.map((t) => [t.ticket, t.owner, t.owner === user ? 'show' : 'hide'])}
          />
          <Say>
            The filter is owner = current_user(). {user} gets{' '}
            {TICKETS.filter((t) => t.owner === user).length} of {TICKETS.length} rows from the same
            SELECT *.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a mask changes values and keeps rows. */
export function CardMask() {
  const [who, setWho] = useState<'support' | 'payments'>('support')
  return (
    <VisualFrame id="filters-card-mask">
      {() => (
        <>
          <Choice
            label="Reader's group"
            options={[
              { value: 'support', label: 'support' },
              { value: 'payments', label: 'payments' },
            ]}
            value={who}
            onChange={setWho}
          />
          <Rows
            head={['order', 'card']}
            rows={CARDS.map((c, i) => [String(i + 1), maskCard(c, who === 'payments')])}
          />
          <Say>
            {who === 'payments'
              ? 'The function returns the stored value for payments. 3 rows.'
              : 'The function returns only the last four digits. Still 3 rows.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: each table needs its own binding. */
export function PerTableMask() {
  const sim = useSim(PER_TABLE)
  const { masked, leads } = sim.state
  return (
    <VisualFrame id="filters-per-table">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="customers" kind="store">
                <Token
                  id="customers"
                  rev={String(masked)}
                  {...(masked ? { state: 'active', word: 'masked' } : { word: 'not masked' })}
                >
                  email
                </Token>
              </Place>
              <Place name="leads" kind="store" empty="no such table">
                {leads && (
                  <Token id="leads" state="failed" word="not masked">
                    email
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<TablesState, TablesEvent>
            sim={sim}
            label="Admin"
            actions={[
              { label: 'SET MASK on customers', event: { type: 'mask' } },
              { label: 'Create table leads', event: { type: 'create' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
