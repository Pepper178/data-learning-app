import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  ENTRY,
  FACTS,
  failed,
  PARTIAL,
  SHARE,
  TIMEOUT_MIN,
  USERS,
  WAIT,
  type EntryEvent,
  type EntryState,
  type Fact,
  type PartialEvent,
  type PartialState,
  type ShareEvent,
  type ShareState,
  type WaitEvent,
  type WaitState,
} from './models/ds-architecture-views'
import {
  CODE,
  currentLines,
  holders,
  LAYERS,
  MACHINE,
  REQUESTS,
  STOPPABLE,
  type Kind,
  type RequestState,
  type Service,
} from './models/ds-request-path'
import { PredictOnce } from './predict-once'

const KINDS = Object.keys(REQUESTS) as Kind[]

function look(s: RequestState, x: Service) {
  if ((s.down as readonly Service[]).includes(x))
    return { state: 'failed' as const, word: 'stopped' }
  const stack = holders(s)
  const i = stack.indexOf(x)
  if (i < 0) return {}
  const next = stack[i + 1]
  return next
    ? { state: 'waiting' as const, word: `waits for ${next}` }
    : { state: 'active' as const, word: 'works on it' }
}

function Platform({ s, still }: { s: RequestState; still: boolean }) {
  const { req } = s
  const at = holders(s).at(-1)
  return (
    <Scene still={still}>
      <Place name="Who asks" empty="nobody yet">
        {req && !at && (
          <Token
            id="request"
            {...(req.status === 'works'
              ? { state: 'new' as const, word: 'answered' }
              : req.status === 'fails'
                ? { state: 'failed' as const, word: 'error' }
                : { word: `from ${REQUESTS[req.kind].from}` })}
          >
            <strong>{REQUESTS[req.kind].label}</strong>
          </Token>
        )}
      </Place>
      {LAYERS.map((layer) => (
        <Place key={layer.name} name={layer.name}>
          {layer.services.map((x) => {
            const l = look(s, x)
            return (
              <Token key={x} id={x} rev={l.word ?? ''} {...l}>
                {x}
              </Token>
            )
          })}
          {req && at && layer.services.includes(at) && (
            <Token id="request" rev={req.at} tone="cat-1">
              <strong>{REQUESTS[req.kind].label}</strong> request
            </Token>
          )}
        </Place>
      ))}
    </Scene>
  )
}

function Results({ s }: { s: RequestState }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <caption>
          {s.down.length === 0 ? 'With everything running' : `With ${s.down.join(', ')} stopped`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Request</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {KINDS.map((k) => (
            <tr key={k}>
              <th scope="row">{REQUESTS[k].label}</th>
              <td>{s.seen[k] === 'works' ? '✓ works' : s.seen[k] ? '✕ fails' : 'not tried'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DsRequestPath() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="ds-request-path">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label="Where each call is configured"
                lines={CODE}
                current={currentLines(s)}
              />
              <Results s={s} />
              <p className="viz__note">
                Every cache is empty here. On the real platform a warm cache can answer some calls.
              </p>
            </>
          }
        >
          <Platform s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Send a request"
            actions={[
              { label: 'Load a dashboard', event: { type: 'send', kind: 'dashboard' } },
              { label: 'Open Airflow', event: { type: 'send', kind: 'airflow' } },
              { label: 'Run dbt', event: { type: 'send', kind: 'dbt' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it"
            actions={STOPPABLE.map((service) => ({
              label: `${s.down.includes(service) ? 'Start' : 'Stop'} ${service}`,
              event: { type: 'toggle' as const, service },
            }))}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const FACT_OPTIONS = (Object.keys(FACTS) as Fact[]).map((value) => ({
  value,
  label: FACTS[value].label,
}))

/** Learn step 1: ask the service that knows. */
export function DsWhereItLives() {
  const [fact, setFact] = useState<Fact>('run')
  const f = FACTS[fact]
  return (
    <VisualFrame id="ds-where-it-lives">
      {() => (
        <>
          <Choice label="Question" options={FACT_OPTIONS} value={fact} onChange={setFact} />
          <div className="ds-terminal">
            <CodePanel label={`Ask ${f.service}, example output`} lines={f.lines} />
          </div>
          <p className="stepper__caption" aria-live="polite">
            <strong>{f.service}.</strong> {f.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one process stops and nobody is told. */
export function DsPartialFailure() {
  return (
    <MiniView<PartialState, PartialEvent>
      id="ds-partial-failure"
      machine={PARTIAL}
      label="Do"
      actions={(s) => [
        { label: s.up ? 'Stop Polaris' : 'Start Polaris', event: { type: 'toggle' } },
        { label: 'StarRocks calls Polaris', event: { type: 'call' } },
      ]}
    >
      {({ state: s }) => (
        <>
          <div className="boxes">
            <Place
              name="polaris"
              kind="process"
              state={s.up ? 'active' : 'failed'}
              word={s.up ? 'running' : 'stopped'}
              empty="answers no calls"
            >
              {s.up && <Token id="answers">answers calls</Token>}
            </Place>
            <Place name="postgres" kind="process" state="active" word="running">
              <Token id="pg">answers calls</Token>
            </Place>
          </div>
          <Place name="starrocks-fe" kind="process" state="active" word="running">
            <Token
              id="view"
              rev={s.seen}
              from="answers"
              {...(s.seen === 'error' && { state: 'failed' as const, word: 'error' })}
            >
              about polaris:{' '}
              {s.seen === 'none'
                ? 'has not called yet'
                : s.seen === 'answer'
                  ? 'answered my last call'
                  : 'could not connect'}
            </Token>
          </Place>
        </>
      )}
    </MiniView>
  )
}

/** Learn step 3: what sharing saves, and what one failure reaches. */
export function DsSharedOrOwn() {
  return (
    <MiniView<ShareState, ShareEvent>
      id="ds-shared-or-own"
      machine={SHARE}
      label="Do"
      actions={(s) => [
        { label: s.down ? 'Start the server' : 'Stop one server', event: { type: 'toggle' } },
        { label: s.shared ? 'Use three servers' : 'Use one server', event: { type: 'design' } },
      ]}
    >
      {({ state: s }) => {
        const groups = s.shared ? [USERS] : USERS.map((u) => [u])
        const lost = s.down ? (s.shared ? USERS.length : 1) : 0
        return (
          <>
            <div className="boxes boxes--3">
              {groups.map((users, i) => {
                const down = s.down && i === 0
                return (
                  <Place
                    key={i}
                    name={s.shared ? 'Silo' : `Silo ${i + 1}`}
                    kind="store"
                    state={down ? 'failed' : 'active'}
                    word={down ? 'stopped' : 'running'}
                  >
                    {users.map((u) => (
                      <Token
                        key={u}
                        id={u}
                        {...(down && { state: 'failed' as const, word: 'not reachable' })}
                      >
                        {u}
                      </Token>
                    ))}
                  </Place>
                )
              })}
            </div>
            <div className="readouts">
              <Readout value={String(groups.length)} label="servers to look after" />
              <Readout
                value={`${lost} of ${USERS.length}`}
                label="buckets lost"
                tone={lost > 0 ? 'bad' : 'neutral'}
              />
            </div>
          </>
        )
      }}
    </MiniView>
  )
}

/** Learn step 4: browsers need the entry point, calls between services do not. */
export function DsEntryRoutes() {
  return (
    <MiniView<EntryState, EntryEvent>
      id="ds-entry-routes"
      machine={ENTRY}
      label="Do"
      actions={(s) => [
        { label: 'Open /metabase', event: { type: 'metabase' } },
        { label: 'Open /airflow', event: { type: 'airflow' } },
        { label: 'dbt runs a query', event: { type: 'dbt' } },
        { label: s.up ? 'Stop Traefik' : 'Start Traefik', event: { type: 'toggle' } },
      ]}
    >
      {({ state: s }) => {
        const hit = (what: EntryEvent['type']) =>
          s.last?.what === what && s.last.ok
            ? { state: 'active' as const, word: 'got the call', rev: s.n + 1 }
            : {}
        return (
          <>
            <Place
              name="Traefik, the entry"
              kind="process"
              stack
              state={s.up ? 'active' : 'failed'}
              word={s.up ? 'running' : 'stopped'}
            >
              <Token id="r-metabase">/metabase → metabase:3000</Token>
              <Token id="r-airflow">/airflow → airflow-api-server:8080</Token>
            </Place>
            <Place name="Inside">
              <Token id="metabase" from="r-metabase" {...hit('metabase')}>
                metabase
              </Token>
              <Token id="airflow" from="r-airflow" {...hit('airflow')}>
                airflow-api-server
              </Token>
              <Token id="starrocks" {...hit('dbt')}>
                starrocks-fe
              </Token>
            </Place>
          </>
        )
      }}
    </MiniView>
  )
}

/** Learn step 5: silence is not an error unless the client has a limit. */
export function DsNoTimeout() {
  return (
    <MiniView<WaitState, WaitEvent>
      id="ds-no-timeout"
      machine={WAIT}
      label="Do"
      actions={(s) => [
        { label: 'Wait 10 minutes', event: { type: 'wait' } },
        {
          label: s.timeout ? 'Remove the timeout' : 'Set a read timeout',
          event: { type: 'timeout' },
        },
      ]}
    >
      {({ state: s }) => (
        <div className="boxes">
          <Place
            name="dbt task"
            kind="process"
            state={failed(s) ? 'failed' : 'waiting'}
            word={failed(s) ? 'failed' : 'running'}
          >
            <Token id="limit">read timeout: {s.timeout ? `${TIMEOUT_MIN} min` : 'none'}</Token>
            <Token id="clock" rev={s.min}>
              {failed(s) ? `gave up after ${s.min} min` : `waiting for ${s.min} min`}
            </Token>
          </Place>
          <Place name="starrocks-fe" kind="process" state="stale" word="cannot be reached">
            <Token id="lost" state="stale" word="lost">
              the answer
            </Token>
          </Place>
        </div>
      )}
    </MiniView>
  )
}
