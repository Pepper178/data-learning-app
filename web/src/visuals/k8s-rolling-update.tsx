import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  counted,
  endpoints,
  IMAGE_LINE,
  leastReady,
  DEFAULTS,
  mostPods,
  podIp,
  podName,
  REPLICAS,
  rollout,
  type Pod,
  type Settings,
  type State,
  type Version,
} from './models/k8s-rolling-update'
import {
  CLUSTER_IP,
  DRAIN,
  DRAIN_NODES,
  draining,
  MIN_AVAILABLE,
  PROBES,
  quarter,
  SERVICE,
  type DrainEvent,
  type DrainState,
  type ProbeEvent,
  type ProbeState,
  type ServiceEvent,
  type ServiceState,
} from './models/k8s-service-views'
import { PredictOnce } from './predict-once'

function look(s: State, p: Pod): { state?: PartState; word: string } {
  if (p.deleting) return { state: 'stale', word: 'Terminating' }
  if (p.ready) return { word: 'ready' }
  if (p.version === 'v2' && s.settings.bad && s.overdue)
    return { state: 'failed', word: 'never ready' }
  return { state: 'waiting', word: 'not ready' }
}

function ReplicaSet({ s, version }: { s: State; version: Version }) {
  const pods = s.pods.filter((p) => p.version === version)
  return (
    <Place
      name={`ReplicaSet ${version}`}
      stack
      empty={
        version === 'v2' && s.created === REPLICAS && s.template === 'v1'
          ? 'not there yet'
          : 'no pods'
      }
      word={`wants ${counted(s, version).length}`}
    >
      {pods.map((p) => (
        <Token key={p.id} id={podName(p)} rev={`${p.ready} ${p.deleting}`} {...look(s, p)}>
          <strong>{podName(p)}</strong>
        </Token>
      ))}
    </Place>
  )
}

function Rollout({ settings, still }: { settings: Settings; still: boolean }) {
  const [machine] = useState(() => rollout(settings))
  const sim = useSim(machine)
  const { s } = sim.state
  const serving = endpoints(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The Deployment, shortened"
            lines={code(s)}
            {...((sim.event?.type === 'apply' || sim.event?.type === 'undo') && {
              current: IMAGE_LINE,
            })}
          />
          <div className="readouts">
            <Readout
              value={`${serving.length} of ${REPLICAS}`}
              label={`pods serving, at least ${leastReady(settings)} allowed`}
              tone={serving.length < REPLICAS ? 'bad' : 'good'}
            />
            <Readout
              value={String(counted(s).length)}
              label={`pods that count, at most ${mostPods(settings)} allowed`}
            />
          </div>
          <p className="viz__note">
            Example names and IPs. The defaults are 25 % for both settings, which is 1 and 1 for 4
            replicas.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <p className="viz__stage">Deployment controller · moves pods from v1 to v2</p>
        <div className="boxes">
          <ReplicaSet s={s} version="v1" />
          <ReplicaSet s={s} version="v2" />
        </div>
        <p className="viz__stage">Service orders-api · traffic goes to ready pods only</p>
        <Place name="Service endpoints" empty="no endpoints: every request fails">
          {serving.map((p) => (
            <Token key={p.id} id={`endpoint-${p.id}`} from={podName(p)}>
              {podIp(p)} · {podName(p)}
            </Token>
          ))}
        </Place>
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="You"
        actions={[
          { label: 'Change the image to v2', event: { type: 'apply' } },
          { label: 'kubectl rollout undo', event: { type: 'undo' } },
        ]}
      />
    </SimColumns>
  )
}

/** Another setting is another rollout: the simulation starts again. */
export default function K8sRollingUpdate() {
  const [settings, setSettings] = useState(DEFAULTS)
  return (
    <VisualFrame id="k8s-rolling-update">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="maxSurge"
              min={0}
              max={2}
              value={settings.surge}
              onChange={(surge) => setSettings({ ...settings, surge })}
            />
            <Slider
              label="maxUnavailable"
              min={0}
              max={2}
              value={settings.unavailable}
              onChange={(unavailable) => setSettings({ ...settings, unavailable })}
            />
            <Toggle
              label="v2 fails its readiness probe"
              pressed={settings.bad}
              onChange={(bad) => setSettings({ ...settings, bad })}
            />
          </div>
          <Rollout key={JSON.stringify(settings)} settings={settings} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: pods change their IPs, the Service does not. */
export function K8sServiceAddress() {
  const sim = useSim(SERVICE)
  const { pods, hit, calls } = sim.state
  return (
    <VisualFrame id="k8s-service-address">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Service dq-api" stack>
              <Token id="service">always {CLUSTER_IP}</Token>
            </Place>
            <Place name="Pods with app=dq-api" kind="process" stack>
              {pods.map((p) => (
                <Token
                  key={p.name}
                  id={p.name}
                  rev={p.name === hit ? calls : ''}
                  from="service"
                  {...(p.name === hit
                    ? { state: 'active', word: 'got the call' }
                    : p.ready
                      ? { word: 'ready' }
                      : { state: 'waiting', word: 'not ready' })}
                >
                  {p.name} · {p.ip}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<ServiceState, ServiceEvent>
            sim={sim}
            label="Try it"
            actions={[
              { label: 'Call the Service', event: { type: 'call' } },
              { label: 'Replace a pod', event: { type: 'replace' } },
              { label: 'New pod is ready', event: { type: 'ready' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: readiness moves traffic, liveness restarts. */
export function K8sProbeEffects() {
  const sim = useSim(PROBES)
  const s = sim.state
  return (
    <VisualFrame id="k8s-probe-effects">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place
                name="Pod price-model"
                kind="process"
                stack
                {...(!s.started && { state: 'waiting', word: 'starting' })}
              >
                <Token id="restarts" rev={s.restarts}>
                  container restarts: <strong>{s.restarts}</strong>
                </Token>
                <Token id="probes" rev={String(s.started)}>
                  probes that run: {s.started ? 'readiness, liveness' : 'startup'}
                </Token>
              </Place>
              <Place name="Service endpoints" stack empty="no traffic to this pod">
                {s.ready && (
                  <Token id="endpoint" from="probes">
                    price-model gets traffic
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<ProbeState, ProbeEvent>
            sim={sim}
            label="Probe result"
            actions={[
              { label: 'Startup succeeds', event: { type: 'startup' } },
              {
                label: s.started && !s.ready ? 'Readiness succeeds' : 'Readiness fails',
                event: { type: 'readiness' },
              },
              { label: 'Liveness fails', event: { type: 'liveness' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a percentage is rounded, and not the same way for both. */
export function K8sSurgeMath() {
  const [replicas, setReplicas] = useState(5)
  const q = quarter(replicas)
  return (
    <VisualFrame id="k8s-surge-math">
      {({ reducedMotion }) => (
        <>
          <Slider label="replicas" min={1} max={12} value={replicas} onChange={setReplicas} />
          <Scene still={reducedMotion}>
            <Place name="Both settings at 25 %" stack>
              <Token id="surge" rev={q.surge}>
                maxSurge: {replicas} × 0.25 = {replicas * 0.25}, rounded up to{' '}
                <strong>{q.surge}</strong>
              </Token>
              <Token id="unavailable" rev={q.unavailable}>
                maxUnavailable: {replicas} × 0.25 = {replicas * 0.25}, rounded down to{' '}
                <strong>{q.unavailable}</strong>
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            During the rollout there are at most {q.most} pods, and at least {q.least}{' '}
            {q.least === 1 ? 'is' : 'are'} ready.
            {q.unavailable === 0 &&
              ' No pod may be missing, so the new one must be ready before an old one goes. The cluster needs room for the extra pod.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: evictions are requests, and the budget can refuse them. */
export function K8sDrainBudget() {
  const sim = useSim(DRAIN)
  const s = sim.state
  const ready = s.pods.filter((p) => p.ready).length
  const node = draining(s)
  const refused = sim.event?.type === 'evict' && sim.before?.pods === s.pods
  return (
    <VisualFrame id="k8s-drain-budget">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="PodDisruptionBudget"
              stack
              {...(refused && { state: 'failed', word: 'refuses: 429' })}
            >
              <Token id="budget" rev={ready}>
                available <strong>{ready}</strong>, minAvailable {MIN_AVAILABLE}
              </Token>
            </Place>
            <div className="boxes">
              {DRAIN_NODES.map((n) => (
                <Place
                  key={n}
                  name={`node-${n}`}
                  kind="process"
                  stack
                  empty="empty, can be updated"
                  {...(s.drained.includes(n) && { state: 'stale', word: 'takes no pods' })}
                >
                  {s.pods
                    .filter((p) => p.node === n)
                    .map((p) => (
                      <Token
                        key={p.id}
                        id={`connect-${p.id}`}
                        {...(p.ready ? { word: 'ready' } : { state: 'waiting', word: 'starting' })}
                      >
                        connect-{p.id}
                      </Token>
                    ))}
                </Place>
              ))}
            </div>
          </Scene>
          <MiniSim<DrainState, DrainEvent>
            sim={sim}
            label="Try it"
            actions={[
              { label: `kubectl drain node-${node ?? 2}`, event: { type: 'evict' } },
              { label: 'Replacement is ready', event: { type: 'ready' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
