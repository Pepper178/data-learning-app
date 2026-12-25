import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  CLAIM,
  CONFIG,
  MOST,
  ORDER,
  secretNote,
  stored,
  terminal,
  type ClaimEvent,
  type ClaimState,
  type ConfigEvent,
  type ConfigState,
  type OrderEvent,
  type OrderState,
} from './models/k8s-config-views'
import {
  cluster,
  manifest,
  NODES,
  type Pod,
  type Setup,
  type State,
} from './models/k8s-statefulset-volumes'
import { PredictOnce } from './predict-once'

const LOOK: Record<Pod['status'], { state?: PartState; word: string }> = {
  new: { state: 'waiting', word: 'Pending' },
  placed: { state: 'waiting', word: 'ContainerCreating' },
  running: { word: 'Running' },
  stuck: { state: 'failed', word: 'Multi-Attach error' },
}

function PodToken({ p }: { p: Pod }) {
  return (
    <Token id={p.name} rev={p.status} from="controller" {...LOOK[p.status]}>
      Pod <strong>{p.name}</strong>
      {p.claim && (
        <>
          <br />
          uses claim {p.claim}
        </>
      )}
    </Token>
  )
}

function ClusterScene({ s, still }: { s: State; still: boolean }) {
  const unplaced = s.pods.filter((p) => p.node === null)
  return (
    <Scene still={still}>
      <p className="viz__stage">Nodes · an emptyDir lives here</p>
      {unplaced.length > 0 && (
        <Place name="Pods without a node" stack>
          {unplaced.map((p) => (
            <PodToken key={p.name} p={p} />
          ))}
        </Place>
      )}
      <div className="boxes boxes--3">
        {NODES.map((node) => (
          <Place key={node} name={node} kind="process" stack empty="no pods">
            {s.pods
              .filter((p) => p.node === node)
              .flatMap((p) => [
                <PodToken key={p.name} p={p} />,
                p.emptyDir && (
                  <Token key={`${p.name}-dir`} id={`${p.name}-dir`} from={p.name}>
                    emptyDir: messages of {p.emptyDir}
                  </Token>
                ),
              ])}
          </Place>
        ))}
      </div>
      <p className="viz__stage">Storage · disks that outlive a pod</p>
      <Place name="Claims and their disks" kind="store" stack empty="none: nothing here is claimed">
        {s.claims.map((c) => (
          <Token
            key={c.name}
            id={c.name}
            rev={`${c.volume} ${c.node} ${c.data}`}
            {...(c.volume
              ? { word: c.node ? `attached to ${c.node}` : 'not attached' }
              : { state: 'waiting', word: 'Pending' })}
          >
            <strong>{c.name}</strong>
            {c.volume && ` → ${c.volume}`}
            <br />
            {c.data ? `messages of ${c.data}` : 'no data'}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

function Cluster({ setup, still }: { setup: Setup; still: boolean }) {
  const [machine] = useState(() => cluster(setup))
  const sim = useSim(machine)
  const { s } = sim.state
  const running = s.pods.filter((p) => p.status === 'running').length
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="The manifest, shortened" lines={manifest(setup, s.replicas)} />
          <div className="readouts">
            <Readout
              value={`${running} of ${s.replicas}`}
              label="members running"
              tone={running < s.replicas ? 'bad' : 'good'}
            />
            <Readout value={String(s.claims.length)} label="claims" />
          </div>
          <p className="viz__note">Example names. Every disk here is ReadWriteOnce.</p>
        </>
      }
    >
      <ClusterScene s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Try it"
        actions={[
          { label: 'Delete the newest running pod', event: { type: 'delete' } },
          s.replicas === 1
            ? { label: 'Scale to 2', event: { type: 'scale', to: 2 } as const }
            : { label: 'Scale to 1', event: { type: 'scale', to: 1 } as const },
        ]}
      />
    </SimColumns>
  )
}

export default function K8sStatefulsetVolumes() {
  const [setup, setSetup] = useState<Setup>({ kind: 'StatefulSet', volume: 'claim' })
  return (
    <VisualFrame id="k8s-statefulset-volumes">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Run Kafka as"
              options={[
                { value: 'StatefulSet', label: 'StatefulSet' },
                { value: 'Deployment', label: 'Deployment' },
              ]}
              value={setup.kind}
              onChange={(kind) => setSetup({ ...setup, kind })}
            />
            <Choice
              label="Keep the messages in"
              options={[
                { value: 'claim', label: 'a claimed disk' },
                { value: 'emptyDir', label: 'an emptyDir' },
              ]}
              value={setup.volume}
              onChange={(volume) => setSetup({ ...setup, volume })}
            />
          </div>
          <Cluster key={`${setup.kind} ${setup.volume}`} setup={setup} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: a file can be rewritten, an environment cannot. */
export function K8sConfigUpdate() {
  const sim = useSim(CONFIG)
  const s = sim.state
  const fresh = (value: number) =>
    value === s.map ? {} : ({ state: 'stale', word: 'old value' } as const)
  return (
    <VisualFrame id="k8s-config-update">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="ConfigMap loader-config" kind="store" stack>
              <Token id="map" rev={s.map}>
                BATCH_SIZE: <strong>{s.map}</strong>
              </Token>
            </Place>
            <div className="boxes">
              <Place name="Pod with env" kind="process" stack>
                <Token id="env" rev={`${s.env} ${s.restarts}`} from="map" {...fresh(s.env)}>
                  $BATCH_SIZE = <strong>{s.env}</strong>
                </Token>
              </Place>
              <Place name="Pod with a file" kind="process" stack>
                <Token id="file" rev={`${s.file} ${s.restarts}`} from="map" {...fresh(s.file)}>
                  /config/BATCH_SIZE: <strong>{s.file}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <MiniSim<ConfigState, ConfigEvent>
            sim={sim}
            label="Try it"
            actions={[
              { label: 'Change the ConfigMap', event: { type: 'change' } },
              { label: 'Wait about a minute', event: { type: 'sync' } },
              { label: 'Restart both pods', event: { type: 'restart' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: two readers, two protections. */
export function K8sSecretReaders() {
  const [encrypted, setEncrypted] = useState(false)
  const [limited, setLimited] = useState(false)
  return (
    <VisualFrame id="k8s-secret-readers">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="Encryption at rest" pressed={encrypted} onChange={setEncrypted} />
            <Toggle label="RBAC: only the app may get it" pressed={limited} onChange={setLimited} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="A stolen backup of etcd" kind="store" stack>
              <Token
                id="etcd"
                rev={String(encrypted)}
                {...(encrypted
                  ? { word: 'unreadable' }
                  : { state: 'failed', word: 'can be decoded' })}
              >
                {stored(encrypted)}
              </Token>
            </Place>
          </Scene>
          <CodePanel label="A developer with kubectl" lines={terminal(!limited)} />
          <p className="viz__note" aria-live="polite">
            {secretNote(encrypted, !limited)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the claim outlives the pod, the disk lives as long as the claim. */
export function K8sClaimBinding() {
  const sim = useSim(CLAIM)
  const s = sim.state
  return (
    <VisualFrame id="k8s-claim-binding">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Pod" kind="process" stack empty="no pod">
                {s.pod && <Token id="pod">minio uses claim media</Token>}
              </Place>
              <Place name="PersistentVolumeClaim" stack empty="no claim">
                {s.claim !== 'none' && (
                  <Token
                    id="claim"
                    rev={s.claim}
                    {...(s.claim === 'bound'
                      ? { word: 'Bound' }
                      : { state: 'waiting', word: 'Pending' })}
                  >
                    media: 100Gi of fast-ssd
                  </Token>
                )}
              </Place>
              <Place name="PersistentVolume" kind="store" stack empty="no disk">
                {s.claim === 'bound' && (
                  <Token id="volume" from="claim">
                    disk-1: 100Gi, for claim media
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<ClaimState, ClaimEvent>
            sim={sim}
            label="Try it"
            actions={[
              s.claim === 'none' || s.pod
                ? { label: 'Create the claim', event: { type: 'claim' } as const }
                : { label: 'Delete the claim', event: { type: 'unclaim' } as const },
              s.pod
                ? { label: 'Delete the pod', event: { type: 'unpod' } as const }
                : { label: 'Create the pod', event: { type: 'pod' } as const },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: up in order, down in reverse, and the claims stay. */
export function K8sOrderedPods() {
  const sim = useSim(ORDER)
  const s = sim.state
  return (
    <VisualFrame id="k8s-ordered-pods">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="StatefulSet pg" kind="process" stack word={`replicas ${s.replicas}`}>
                {s.pods.map((p) => (
                  <Token
                    key={p.id}
                    id={`pg-${p.id}`}
                    rev={String(p.ready)}
                    {...(p.ready ? { word: 'ready' } : { state: 'waiting', word: 'starting' })}
                  >
                    pg-{p.id}
                  </Token>
                ))}
              </Place>
              <Place name="Claims" kind="store" stack>
                {Array.from({ length: s.claims }, (_, id) => (
                  <Token key={id} id={`claim-${id}`} from={`pg-${id}`}>
                    data-pg-{id}
                  </Token>
                ))}
              </Place>
            </div>
          </Scene>
          <MiniSim<OrderState, OrderEvent>
            sim={sim}
            label="Try it"
            actions={[
              { label: 'Let the controller work', event: { type: 'work' } },
              { label: 'Scale to 1', event: { type: 'scale', to: 1 } },
              { label: `Scale to ${MOST}`, event: { type: 'scale', to: MOST } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
