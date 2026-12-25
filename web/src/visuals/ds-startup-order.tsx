import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  BUCKET_S,
  CAPACITY,
  CLIENTS,
  firstSuccess,
  herd,
  INTERVAL_S,
  JOB,
  LEASE,
  LEASE_S,
  minutes,
  PROBE,
  RETRIES,
  TRIES,
  type JobEvent,
  type JobState,
  type LeaseEvent,
  type LeaseState,
  type Policy,
  type ProbeEvent,
  type ProbeState,
} from './models/ds-coordination-views'
import {
  code,
  currentLines,
  machine,
  SERVICES,
  waitsFor,
  type Service,
  type Setup,
  type StartState,
} from './models/ds-startup-order'
import { PredictOnce } from './predict-once'

/** State, word and detail of one container. */
function look(setup: Setup, s: StartState, x: Service) {
  const { status, until } = s.all[x]
  const job = x === 'polaris-init' || x === 'starrocks-init'
  const looks: Record<typeof status, { state: PartState; word: string; text: string }> = {
    absent: { state: 'idle', word: '', text: 'no container' },
    waiting: { state: 'waiting', word: 'created', text: `waits for ${waitsFor(setup, x)}` },
    busy: job
      ? { state: 'active', word: 'running', text: `ends at ${until} s` }
      : { state: 'waiting', word: 'started, not ready', text: `ready at ${until} s` },
    up: {
      state: 'active',
      word: x === 'airflow-scheduler' ? 'running' : 'healthy',
      text: 'answers',
    },
    done: { state: 'idle', word: 'exited 0', text: 'finished' },
    failed: { state: 'failed', word: 'exited 1', text: s.error ?? 'failed' },
    never: { state: 'stale', word: 'not started', text: 'its condition failed' },
  }
  return looks[status]
}

function Platform({ setup, s, still }: { setup: Setup; s: StartState; still: boolean }) {
  return (
    <Scene still={still}>
      <p className="viz__stage">
        {s.t} s after the start · make up:{' '}
        {s.command === 'none' ? 'not running' : s.command === 'running' ? 'waits' : s.command}
      </p>
      <Place name="Containers, in the order they depend on each other" stack>
        {SERVICES.map((x) => {
          const l = look(setup, s, x)
          return (
            <Token key={x} id={x} rev={`${l.word} ${l.text}`} state={l.state} word={l.word}>
              <strong>{x}</strong>
              <br />
              {l.text}
            </Token>
          )
        })}
      </Place>
      <Place name="Volume of the catalog" kind="store" empty="no catalog yet">
        {s.catalog && (
          <Token id="catalog" from="polaris-init">
            catalog <strong>warehouse</strong>
          </Token>
        )}
      </Place>
    </Scene>
  )
}

function StartUp({ setup, still }: { setup: Setup; still: boolean }) {
  const [m] = useState(() => machine(setup))
  const sim = useSim(m)
  const { s } = sim.state
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="compose.yml, shortened" lines={code(setup)} current={currentLines(s)} />
          <div className="readouts">
            <Readout
              value={
                s.command === 'exit 0'
                  ? 'exit 0'
                  : s.command === 'exit 1'
                    ? 'exit 1'
                    : s.command === 'running'
                      ? 'waiting'
                      : '–'
              }
              label="make up"
              tone={s.command === 'exit 0' ? 'good' : s.command === 'exit 1' ? 'bad' : 'neutral'}
            />
            <Readout value={String(s.ups)} label="times make up ran" />
          </div>
          <p className="viz__note">
            Example times. Only the containers around the catalog are shown.
          </p>
        </>
      }
    >
      <Platform setup={setup} s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="You"
        actions={[
          { label: s.ups === 0 ? 'make up' : 'make up again', event: { type: 'up' } },
          { label: 'make down', event: { type: 'down' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[{ label: 'Polaris crashes', event: { type: 'crash' } }]}
      />
    </SimColumns>
  )
}

const CONDITIONS = [
  { value: 'service_started', label: 'service_started' },
  { value: 'service_healthy', label: 'service_healthy' },
] as const

export default function DsStartupOrder() {
  const [setup, setSetup] = useState<Setup>({ condition: 'service_started', idempotent: true })
  return (
    <VisualFrame id="ds-startup-order">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="polaris-init waits for"
              options={CONDITIONS}
              value={setup.condition}
              onChange={(condition) => setSetup({ ...setup, condition })}
            />
            <Toggle
              label="The job checks before it creates"
              pressed={setup.idempotent}
              onChange={(idempotent) => setSetup({ ...setup, idempotent })}
            />
          </div>
          <StartUp key={JSON.stringify(setup)} setup={setup} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: the status follows the probes, not the process. */
export function DsReadyProbe() {
  return (
    <MiniView<ProbeState, ProbeEvent>
      id="ds-ready-probe"
      machine={PROBE}
      label="Do"
      actions={(s) => [
        { label: 'Wait for the next probe', event: { type: 'probe' } },
        {
          label: s.readyAt > 60 ? 'Use a normal start' : 'Use a slow start',
          event: { type: 'slow' },
        },
      ]}
    >
      {({ state: s }) => (
        <Place
          name="starrocks-fe"
          kind="process"
          state={
            s.status === 'healthy' ? 'active' : s.status === 'unhealthy' ? 'failed' : 'waiting'
          }
          word={s.status}
        >
          <Token id="process">process: running since second 0</Token>
          {Array.from({ length: s.t / INTERVAL_S }, (_, i) => {
            const at = (i + 1) * INTERVAL_S
            const ok = at >= s.readyAt
            return (
              <Token key={at} id={`probe-${at}`}>
                {at} s {ok ? '✓' : '✕'}
              </Token>
            )
          })}
          <Token id="fails" rev={s.fails}>
            failures in a row: {s.fails}, unhealthy at {RETRIES}
          </Token>
        </Place>
      )}
    </MiniView>
  )
}

/** Learn step 2: which try finds the dependency ready. */
export function DsWaveBackoff() {
  const [ready, setReady] = useState(6)
  const hit = firstSuccess(ready)
  const at = TRIES[hit]
  const shown = hit < 0 ? TRIES : TRIES.slice(0, hit + 1)
  return (
    <VisualFrame id="ds-wave-backoff">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Vault can be used after"
              min={1}
              max={45}
              value={ready}
              onChange={setReady}
              format={(v) => `${v} min`}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place
              name="Tries to sync the wave"
              {...(hit < 0
                ? { state: 'failed' as const, word: 'gave up' }
                : { word: `try ${hit + 1} works` })}
            >
              {shown.map((t, i) => (
                <Token
                  key={t}
                  id={`try-${i}`}
                  state={i === hit ? 'active' : 'idle'}
                  word={i === hit ? 'works' : '✕'}
                >
                  {minutes(t)}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {at === undefined
              ? `The last of the 10 retries comes after ${minutes(TRIES.at(-1) ?? 0)}. Vault is not ready by then, so the sync fails and somebody has to start it again.`
              : `Vault is ready after ${ready} min, and the next try comes at ${minutes(at)}. ${at === ready ? 'No time is lost.' : `Longer waits spare Vault, but ${minutes(at - ready)} pass unused.`}`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a job that stops at "exists" also skips what comes after. */
export function DsIdempotentJob() {
  return (
    <MiniView<JobState, JobEvent>
      id="ds-idempotent-job"
      machine={JOB}
      label="Do"
      actions={(s) => [
        { label: 'Run starrocks-init', event: { type: 'run' } },
        { label: 'Change the password in .env', event: { type: 'password' } },
        { label: s.checks ? 'Do not check' : 'Check first', event: { type: 'checks' } },
      ]}
    >
      {({ state: s }) => (
        <div className="boxes">
          <Place
            name="starrocks-init"
            kind="process"
            stack
            state={s.result === 'exit 1' ? 'failed' : 'idle'}
            word={s.result === 'none' ? 'not run yet' : `run ${s.runs}: ${s.result}`}
          >
            <Token id="step-node" rev={String(s.checks)}>
              1. {s.checks ? 'add the node if it is missing' : 'add the node'}
            </Token>
            <Token id="step-password" rev={s.env}>
              2. set password {s.env} from .env
            </Token>
          </Place>
          <Place name="StarRocks" kind="store" stack>
            <Token id="node" rev={String(s.node)}>
              compute nodes: <strong>{s.node ? 'starrocks-cn' : 'none'}</strong>
            </Token>
            <Token
              id="password"
              rev={s.inside}
              {...(s.inside !== s.env && { state: 'waiting' as const, word: 'not what .env says' })}
            >
              password <strong>{s.inside}</strong>
            </Token>
          </Place>
        </div>
      )}
    </MiniView>
  )
}

const POLICIES = [
  { value: 'fixed', label: 'Every 4 s' },
  { value: 'backoff', label: 'Backoff' },
  { value: 'jitter', label: 'Backoff + jitter' },
] as const

const HERD_NOTE: Record<Policy, string> = {
  fixed: 'All clients come back in the same second, again and again. Most are refused each time.',
  backoff:
    'The waits grow, so there are fewer calls. But all clients still wait equally long and arrive together.',
  jitter:
    'Each client waits a random part of the growing delay. After the first second the calls spread out, and Polaris can answer them when it is back.',
}

/** Learn step 4: when forty clients call again. */
export function DsRetryHerd() {
  const [policy, setPolicy] = useState<Policy>('fixed')
  const h = herd(policy)
  return (
    <VisualFrame id="ds-retry-herd">
      {() => (
        <>
          <Choice
            label={`${CLIENTS} notebooks lost Polaris at second 0. They try again:`}
            options={POLICIES}
            value={policy}
            onChange={setPolicy}
          />
          <p className="viz__note">
            Calls in the busiest second of each period. Polaris is back at 6 s and takes {CAPACITY}{' '}
            calls per second; ✕ marks more than that.
          </p>
          <ul className="bars">
            {h.busiest.map((calls, i) => (
              <li key={i} className="bar-row">
                <span className="bar-row__name">{i * BUCKET_S} s</span>
                <span className="bar-row__track" aria-hidden="true">
                  {calls > 0 && (
                    <span
                      className={`bar-row__fill${calls > CAPACITY ? ' is-hot' : ''}`}
                      style={{ width: `${(calls / CLIENTS) * 100}%` }}
                    />
                  )}
                </span>
                <span className="bar-row__value">
                  {calls > CAPACITY ? '✕ ' : ''}
                  {calls}
                </span>
              </li>
            ))}
          </ul>
          <div className="readouts">
            <Readout value={String(h.calls)} label="calls in total" />
            <Readout value={`${h.lastServed} s`} label="until everyone is served" />
          </div>
          <p className="stepper__caption" aria-live="polite">
            {HERD_NOTE[policy]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: leadership that runs out by itself. */
export function DsLeaderLease() {
  return (
    <MiniView<LeaseState, LeaseEvent>
      id="ds-leader-lease"
      machine={LEASE}
      label="Do"
      actions={(s) => [
        { label: '5 seconds pass', event: { type: 'time' } },
        { label: s.paused ? 'A wakes up' : 'Freeze A', event: { type: 'pause' } },
      ]}
    >
      {({ state: s }) => {
        const role = (acts: boolean) => (acts ? 'acts as leader' : 'waits')
        return (
          <>
            <Place name="Lease" kind="store">
              <Token id="holder" rev={`${s.holder}`}>
                holder <strong>{s.holder}</strong>
              </Token>
              <Token id="term">term {s.term}</Token>
              <Token id="renewed" rev={s.renewed}>
                renewed {s.t - s.renewed} s ago, free after {LEASE_S} s
              </Token>
            </Place>
            <div className="boxes">
              <Place
                name="Controller A"
                kind="process"
                state={s.paused ? 'failed' : s.believes ? 'active' : 'idle'}
                word={s.paused ? 'frozen' : role(s.believes)}
              >
                <Token id="a" rev={String(s.believes)}>
                  {s.believes
                    ? 'thinks it is the leader of term 1'
                    : `knows that ${s.holder} leads`}
                </Token>
              </Place>
              <Place
                name="Controller B"
                kind="process"
                state={s.holder === 'B' ? 'active' : 'idle'}
                word={role(s.holder === 'B')}
              >
                <Token id="b" rev={s.term}>
                  {s.holder === 'B' ? `is the leader of term ${s.term}` : 'watches the lease'}
                </Token>
              </Place>
            </div>
          </>
        )
      }}
    </MiniView>
  )
}
