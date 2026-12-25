import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, resolve, type Caller, type Target } from './models/ds-name-resolution'
import {
  ASKERS,
  ENDPOINTS,
  HAIRPIN,
  lookups,
  NAMES,
  POD_IPS,
  PUBLIC_IP,
  ROUTES,
  TRAEFIK_IP,
  VIRTUAL_IP,
  type Asker,
  type EndpointEvent,
  type EndpointState,
  type HairpinEvent,
  type HairpinState,
  type NameCase,
  type Route,
} from './models/ds-naming-views'

const CALLERS = [
  { value: 'laptop', label: 'Laptop' },
  { value: 'pod', label: 'Pod (airflow)' },
  { value: 'compose', label: 'Compose container' },
] as const

const TARGETS = [
  { value: 'short', label: 'silo' },
  { value: 'namespaced', label: 'silo.storage' },
  { value: 'public', label: 'public host' },
] as const

export default function DsNameResolution() {
  const [caller, setCaller] = useState<Caller>('pod')
  const [target, setTarget] = useState<Target>('short')
  const [step, setStep] = useState(0)
  const r = resolve(caller, target)
  const at = Math.min(step, r.steps.length - 1)
  const done = at === r.steps.length - 1

  return (
    <VisualFrame id="ds-name-resolution">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Caller"
              options={CALLERS}
              value={caller}
              onChange={(v) => {
                setCaller(v)
                setStep(0)
              }}
            />
            <Choice
              label="Name"
              options={TARGETS}
              value={target}
              onChange={(v) => {
                setTarget(v)
                setStep(0)
              }}
            />
          </div>
          <p className="viz__note">
            Looking up <code>{r.name}</code>
          </p>
          <StepPlayer captions={r.steps.map((s) => s.text)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Lookups so far">
            {r.steps.slice(0, at + 1).map((s, i) => (
              <li
                key={i}
                className={`chip chip--wrap ${s.ok === false ? 'cat-4' : s.ok ? 'cat-1' : 'cat-2'}`}
              >
                {s.text}
                {s.ok === false ? ' ✕' : s.ok ? ' ✓' : ''}
              </li>
            ))}
          </ol>
          <CodePanel
            label={CODE[caller].label}
            lines={CODE[caller].lines}
            current={r.steps[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout
              value={done ? r.result : '…'}
              label="answer"
              tone={done ? (r.ok ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: the Service stays while the pod behind it changes. */
export function DsServiceEndpoints() {
  return (
    <MiniView<EndpointState, EndpointEvent>
      id="ds-service-endpoints"
      machine={ENDPOINTS}
      label="Do"
      actions={() => [
        { label: 'Replace the pod', event: { type: 'restart' } },
        { label: 'Call silo.storage', event: { type: 'name' } },
        { label: `Call ${POD_IPS[0]}`, event: { type: 'ip' } },
      ]}
    >
      {({ state: s }) => {
        const works = s.last === 'name' || (s.last === 'ip' && s.noted)
        return (
          <>
            <Place name="Service silo" stack>
              <Token id="name">name: silo.storage</Token>
              <Token id="virtual">virtual IP: {VIRTUAL_IP}</Token>
              <Token id="endpoint" rev={s.pod} from="ip">
                points at: {POD_IPS[s.pod]}
              </Token>
            </Place>
            <Place name="Silo pod" kind="process">
              <Token id="ip" rev={s.pod}>
                {POD_IPS[s.pod]}
              </Token>
              {works && (
                <Token id="call" state="active" word="arrived">
                  call by {s.last === 'name' ? 'name' : 'address'}
                </Token>
              )}
            </Place>
            {s.last === 'ip' && !s.noted && (
              <Place name="Nobody at this address">
                <Token id="call" state="failed" word="failed">
                  call to {POD_IPS[0]}
                </Token>
              </Place>
            )}
          </>
        )
      }}
    </MiniView>
  )
}

const NAME_OPTIONS = (Object.keys(NAMES) as NameCase[]).map((value) => ({
  value,
  label: NAMES[value].label,
}))

/** Learn step 2: the lookups that one name causes. */
export function DsSearchList() {
  const [which, setWhich] = useState<NameCase>('short')
  const { name } = NAMES[which]
  const tries = lookups(name)
  return (
    <VisualFrame id="ds-search-list">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The app asks for"
            options={NAME_OPTIONS}
            value={which}
            onChange={setWhich}
          />
          <Scene still={reducedMotion}>
            <Place name="Lookups, in order" stack>
              {tries.map(({ asked, found }, i) => (
                <Token
                  key={i}
                  id={`try-${i}`}
                  rev={asked}
                  {...(found
                    ? { state: 'active' as const, word: 'found' }
                    : { state: 'stale' as const, word: 'does not exist' })}
                >
                  {i + 1}. {asked}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            <code>{name}</code>: {tries.length} {tries.length === 1 ? 'lookup' : 'lookups'}.{' '}
            {which === 'dot'
              ? 'The dot at the end says that the name is complete, so the search list is skipped.'
              : `The name has ${name.split('.').length - 1} ${which === 'short' ? 'dot' : 'dots'}, fewer than 5, so the search list comes first.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const ASKER_OPTIONS = (Object.keys(ASKERS) as Asker[]).map((value) => ({
  value,
  label: ASKERS[value].label,
}))

/** Learn step 3: a service name is known on its project network only. */
export function DsComposeNames() {
  const [who, setWho] = useState<Asker>('inside')
  const a = ASKERS[who]
  return (
    <VisualFrame id="ds-compose-names">
      {() => (
        <>
          <Choice label="Who looks up silo" options={ASKER_OPTIONS} value={who} onChange={setWho} />
          <div className="ds-terminal">
            <CodePanel label="Terminal, example output" lines={a.lines} />
          </div>
          <p className="stepper__caption" aria-live="polite">
            <strong>{a.found ? 'Found.' : 'Not found.'}</strong> {a.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const ROUTE_OPTIONS = (Object.keys(ROUTES) as Route[]).map((value) => ({
  value,
  label: ROUTES[value].label,
}))

/** Learn step 4: the path on its way to the app. */
export function DsStripPrefix() {
  const [route, setRoute] = useState<Route>('strip')
  const r = ROUTES[route]
  return (
    <VisualFrame id="ds-strip-prefix">
      {({ reducedMotion }) => (
        <>
          <Choice label="Route" options={ROUTE_OPTIONS} value={route} onChange={setRoute} />
          <Scene still={reducedMotion}>
            <Place name="Browser asks for">
              <Token id="asked" rev={r.asked}>
                {r.asked}
              </Token>
            </Place>
            <Place name="Middleware in Traefik">
              <Token id="middleware" rev={r.middleware}>
                {r.middleware}
              </Token>
            </Place>
            <Place name="App" word={r.app}>
              <Token
                id="gets"
                rev={route}
                from="asked"
                state={r.ok ? 'active' : 'failed'}
                word={r.ok ? 'answers' : 'unknown path'}
              >
                {r.gets}
              </Token>
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {r.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: the same public name, answered differently inside the cluster. */
export function DsHairpin() {
  return (
    <MiniView<HairpinState, HairpinEvent>
      id="ds-hairpin"
      machine={HAIRPIN}
      label="Do"
      actions={(s) => [
        { label: 'The laptop calls', event: { type: 'laptop' } },
        { label: 'The pod calls', event: { type: 'pod' } },
        { label: s.rewrite ? 'Remove the rewrite' : 'Add the rewrite', event: { type: 'rewrite' } },
      ]}
    >
      {({ state: s }) => {
        const lost = s.last === 'pod' && !s.rewrite
        return (
          <>
            <Place name="data.example.org is" stack>
              <Token id="public">{PUBLIC_IP} for the laptop</Token>
              <Token id="inside" rev={String(s.rewrite)}>
                {s.rewrite ? TRAEFIK_IP : PUBLIC_IP} for the pod
              </Token>
            </Place>
            <div className="boxes">
              <Place name="Router, public side" empty="nothing stuck here">
                {lost && (
                  <Token id="request" from="inside" state="failed" word="timed out">
                    request of the pod
                  </Token>
                )}
              </Place>
              <Place name="Traefik" kind="process" empty="no request yet">
                {s.last && !lost && (
                  <Token
                    id="request"
                    rev={s.last}
                    from={s.last === 'pod' ? 'inside' : 'public'}
                    state="active"
                    word="arrived"
                  >
                    request of the {s.last}
                  </Token>
                )}
              </Place>
            </div>
          </>
        )
      }}
    </MiniView>
  )
}
