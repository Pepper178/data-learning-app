import { useState } from 'react'

import { MiniScene } from './gitops-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  APPS,
  canStart,
  code,
  healthyCount,
  lineOf,
  rootSays,
  waitsFor,
  waves,
  type State,
} from './models/argocd-sync-waves'
import {
  firstSuccess,
  HOOKS,
  inOrder,
  minutes,
  ROOT,
  rootSees,
  TRIES,
  trino,
  type ChildHealth,
  type HookEvent,
  type HookState,
  type PhaseResult,
  type RootEvent,
  type RootState,
} from './models/argocd-wave-views'
import { PredictOnce } from './predict-once'

function look(s: State, app: (typeof APPS)[number]): { state?: PartState; word: string } {
  const status = s.status[app.name]
  if (status === 'absent') return { state: 'stale', word: 'not created' }
  if (status === 'healthy') return { word: 'Healthy' }
  if (canStart(s, app)) return { state: 'active', word: 'Progressing' }
  if (app.name === 'airflow' && s.failedMigrations > 0)
    return { state: 'failed', word: 'migration failed, retries' }
  return { state: 'waiting', word: `Progressing, ${app.missing}` }
}

function Waves({ check, still }: { check: boolean; still: boolean }) {
  const [machine] = useState(() => waves(check))
  const sim = useSim(machine)
  const { s } = sim.state
  const before = sim.before?.s
  const changed = before && APPS.find((a) => before.status[a.name] !== s.status[a.name])
  const healthy = healthyCount(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Health check and waves"
            lines={code(s)}
            {...(changed && { current: lineOf(changed.name) })}
          />
          <div className="readouts">
            <Readout
              value={`${healthy} of ${APPS.length}`}
              label="child apps healthy"
              tone={healthy === APPS.length ? 'good' : 'neutral'}
            />
            <Readout
              value={s.failedMigrations === 0 ? 'none' : 'at least 1'}
              label="failed migrations"
              tone={s.failedMigrations === 0 ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note">
            Real apps start at the same time and take minutes. Here they become ready one by one.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Place
          name="Root Application"
          kind="process"
          stack
          {...(waitsFor(s)
            ? { state: 'waiting' as const, word: rootSays(s) }
            : { word: rootSays(s) })}
        >
          <Token id="sees">
            health of child apps: {s.check ? 'read from each child' : 'not visible'}
          </Token>
        </Place>
        <Place name="Child Applications, by wave" stack>
          {APPS.map((a) => (
            <Token key={a.name} id={a.name} rev={s.status[a.name]} {...look(s, a)}>
              <strong>{a.wave}</strong> · {a.name}
            </Token>
          ))}
        </Place>
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="A person"
        actions={[{ label: 'Unseal Vault', event: { type: 'unseal' } }]}
      />
    </SimColumns>
  )
}

/** Another setting is another sync: the simulation starts again. */
export default function ArgocdSyncWaves() {
  const [check, setCheck] = useState(true)
  return (
    <VisualFrame id="argocd-sync-waves">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="Health check for child apps" pressed={check} onChange={setCheck} />
          </div>
          <Waves key={String(check)} check={check} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: file, Application, objects. */
export function ArgocdRootApp() {
  return (
    <MiniScene<RootState, RootEvent>
      id="argocd-root-app"
      machine={ROOT}
      label="Try it"
      actions={(s) => [
        { label: s.file ? 'Delete redis.yaml' : 'Add redis.yaml', event: { type: 'git' } },
        { label: 'Root app syncs', event: { type: 'root' } },
        {
          label: s.app === 'deleting' ? 'Finalizer cleans up' : 'Child app syncs',
          event: { type: 'child' },
        },
      ]}
    >
      {(s) => (
        <div className="boxes">
          <Place name="Git, apps/dev" kind="store" stack>
            <Token id="traefik-file">traefik.yaml</Token>
            {s.file && <Token id="redis-file">redis.yaml</Token>}
          </Place>
          <Place name="Applications" stack>
            <Token id="traefik-app">traefik</Token>
            {s.app !== 'none' && (
              <Token
                id="redis-app"
                rev={s.app}
                from="redis-file"
                {...(s.app === 'deleting' && { state: 'stale' as const, word: 'deleting' })}
              >
                redis
              </Token>
            )}
          </Place>
          <Place name="Their objects" kind="process" stack>
            <Token id="traefik-pods">traefik pods, Service</Token>
            {s.objects && (
              <Token id="redis-pods" from="redis-app">
                redis pods, Service
              </Token>
            )}
          </Place>
        </div>
      )}
    </MiniScene>
  )
}

/** Learn step 2: change one wave, and the whole order changes. */
export function ArgocdWaveOrder() {
  const [wave, setWave] = useState(0)
  const order = inOrder(trino(wave))
  return (
    <VisualFrame id="argocd-wave-order">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="sync-wave of trino-worker"
            min={-2}
            max={2}
            value={wave}
            onChange={setWave}
          />
          <Scene still={reducedMotion}>
            <Place name="Argo CD applies, from top to bottom" stack>
              {order.map((r, i) => (
                <Token
                  key={r.name}
                  id={r.name}
                  rev={i}
                  word={`${r.phase}, wave ${r.wave}`}
                  {...(r.name === 'trino-worker' && { state: 'active' as const })}
                >
                  {i + 1}. {r.kind} {r.name}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {wave === 0
              ? 'All four resources are in wave 0, so the kind decides, then the name.'
              : wave < 0
                ? 'A lower wave goes first. The workers must be healthy before the rest is applied.'
                : 'A higher wave goes last. The workers wait until all of wave 0 is healthy.'}{' '}
            The PreSync hook runs first in any case: the phase counts before the wave.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const CHILD_HEALTH: readonly { value: ChildHealth; label: ChildHealth }[] = [
  { value: 'Progressing', label: 'Progressing' },
  { value: 'Healthy', label: 'Healthy' },
  { value: 'Degraded', label: 'Degraded' },
]

/** Learn step 3: what the Lua check lets the root see. */
export function ArgocdChildHealth() {
  const [check, setCheck] = useState(false)
  const [child, setChild] = useState<ChildHealth>('Progressing')
  const { sees, next, why } = rootSees(check, child)
  const stops = next === 'waits' || next === 'does not start'
  return (
    <VisualFrame id="argocd-child-health">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="The child app loki is"
              options={CHILD_HEALTH}
              value={child}
              onChange={setChild}
            />
            <Toggle label="Health check in argocd-cm" pressed={check} onChange={setCheck} />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Application loki" kind="process" stack>
                <Token id="child" rev={child}>
                  status.health: <strong>{child}</strong>
                </Token>
              </Place>
              <Place name="The root sees" kind="process" stack>
                <Token id="sees" rev={sees} from="child">
                  {sees}
                </Token>
                <Token
                  id="next"
                  rev={next}
                  {...(stops
                    ? {
                        state: next === 'waits' ? ('waiting' as const) : ('failed' as const),
                        word: next,
                      }
                    : { state: 'active' as const, word: next })}
                >
                  next wave
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {why}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const PHASE_LOOK: Record<PhaseResult, PartState> = {
  'not yet': 'idle',
  ran: 'active',
  failed: 'failed',
  'not started': 'stale',
  skipped: 'stale',
}

/** Learn step 4: a full sync runs hooks, a self-heal does not. */
export function ArgocdHookPhases() {
  return (
    <MiniScene<HookState, HookEvent>
      id="argocd-hook-phases"
      machine={HOOKS}
      label="Start a sync"
      actions={() => [
        { label: 'New commit', event: { type: 'commit' } },
        { label: 'Self-heal', event: { type: 'heal' } },
        { label: 'New commit, PreSync fails', event: { type: 'fail' } },
      ]}
    >
      {(s, sim) => (
        <Place name="Phases of this sync" stack>
          {(
            [
              ['PreSync', `Job dq-migrate · runs so far: ${s.pre}`],
              ['Sync', 'Deployment and Service dq-api'],
              ['PostSync', `Job dq-smoke-test · runs so far: ${s.post}`],
            ] as const
          ).map(([phase, what], i) => {
            const result = s.phases[i] ?? 'not yet'
            return (
              <Token
                key={phase}
                id={phase}
                rev={`${result} ${sim.history.length}`}
                state={PHASE_LOOK[result]}
                word={result}
              >
                <strong>{phase}</strong> · {what}
              </Token>
            )
          })}
        </Place>
      )}
    </MiniScene>
  )
}

/** Learn step 5: retries with backoff wait for a slow dependency, up to a limit. */
export function ArgocdRetryBackoff() {
  const [ready, setReady] = useState(4)
  const found = firstSuccess(ready * 60)
  const shown = found ? TRIES.slice(0, found.tries) : TRIES
  return (
    <VisualFrame id="argocd-retry-backoff">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="The database is ready after"
            min={0}
            max={46}
            step={2}
            value={ready}
            onChange={setReady}
            format={(v) => `${v} min`}
          />
          <Scene still={reducedMotion}>
            <Place name="Tries, minutes after the first one">
              {shown.map((t, i) => (
                <Token
                  key={t}
                  id={`try-${i}`}
                  {...(found && i === found.tries - 1
                    ? { state: 'active' as const, word: 'works' }
                    : { state: 'failed' as const, word: 'fails' })}
                >
                  {t / 60}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {found
              ? `Try ${found.tries}, after ${minutes(found.at)}, finds the database ready.`
              : `All 10 retries are used after ${minutes(TRIES.at(-1) ?? 0)}. The sync stays failed until a new commit or a sync by hand.`}{' '}
            Argo CD multiplies the duration of 30 s by the factor before the first wait, so that is
            1 min. The waits double and stop growing at 5 min.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
