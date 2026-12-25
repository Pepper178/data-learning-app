import { CodePanel } from './kit/CodePanel'
import { Readout } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  actorOf,
  code,
  counted,
  duration,
  LOST,
  machine,
  NODES,
  PREDICTIONS,
  readyPods,
  unscheduled,
  type Actor,
  type ClusterEvent,
  type ClusterState,
  type NodeName,
  type Pod,
} from './models/k8s-reconcile'

type ClusterSim = Sim<ClusterState, ClusterEvent>

const WHO: Record<Actor, string> = {
  you: 'you',
  'deployment-controller': 'Deployment controller',
  'replicaset-controller': 'ReplicaSet controller',
  scheduler: 'scheduler',
  'node-controller': 'node controller',
  kubelet: 'kubelet',
}

function podState(p: Pod): { state?: PartState; word?: string } {
  if (p.deleting) return { state: 'waiting', word: 'Terminating' }
  if (p.phase === 'Pending') return { state: 'waiting', word: 'Pending' }
  return p.ready ? { word: 'Running, ready' } : { state: 'waiting', word: 'Running, not ready' }
}

/** The part a pod's row was last written by, so the change slides in from there. */
function writer(sim: ClusterSim, p: Pod): string {
  const actor = actorOf(sim.event)
  if (actor === 'kubelet') return `container-${p.name}`
  return actor === null || actor === 'you' ? 'request' : actor
}

function Store({ sim }: { sim: ClusterSim }) {
  const s = sim.state
  return (
    <Place name="etcd" kind="store" stack>
      {s.deployment !== null && (
        <Token id="deployment" rev={s.deployment} from="request">
          Deployment orders-api · replicas <strong>{s.deployment}</strong>
        </Token>
      )}
      {s.replicaSet !== null && (
        <Token id="replicaset" rev={s.replicaSet} from="deployment-controller">
          ReplicaSet orders-api-6c9d7f5b8 · replicas <strong>{s.replicaSet}</strong>
        </Token>
      )}
      {s.pods.map((p) => (
        <Token
          key={p.name}
          id={`pod-${p.name}`}
          rev={[p.node, p.phase, p.ready, p.deleting].join()}
          from={writer(sim, p)}
          {...podState(p)}
        >
          Pod <strong>{p.name}</strong> · {p.node ?? 'no node'} ·
        </Token>
      ))}
      <Token
        id="node-2-object"
        rev={s.ready}
        from="node-controller"
        {...(s.ready === 'Unknown' && { state: 'failed', word: 'tainted unreachable' })}
      >
        Node node-2 · Ready = <strong>{s.ready}</strong>
      </Token>
    </Place>
  )
}

/** A process that compares two things it reads from the API. */
function Watcher({ sim, actor, children }: { sim: ClusterSim; actor: Actor; children: string }) {
  const acted = actorOf(sim.event) === actor
  const nextUp = actorOf(machine.next(sim.state)) === actor
  const now = acted
    ? ({ state: 'active', word: 'writes' } as const)
    : nextUp
      ? ({ state: 'waiting', word: 'has work' } as const)
      : ({ word: 'watching' } as const)
  const name = WHO[actor]
  return (
    <Place name={name.charAt(0).toUpperCase() + name.slice(1)} kind="process" {...now}>
      <Token id={actor}>{children}</Token>
    </Place>
  )
}

/** The kubelet on this node did something in the last event. */
function kubeletActed(sim: ClusterSim, node: NodeName): boolean {
  if (actorOf(sim.event) !== 'kubelet') return false
  if (sim.event?.type === 'reconnect-node') return node === LOST
  const view = (s: ClusterState | null) =>
    JSON.stringify([
      s?.containers.filter((c) => c.node === node),
      s?.pods.filter((p) => p.node === node),
    ])
  return view(sim.before) !== view(sim.state)
}

function NodeBox({ sim, node }: { sim: ClusterSim; node: NodeName }) {
  const s = sim.state
  const cut = node === LOST && s.silent !== null
  return (
    <Place
      name={node}
      kind="process"
      stack
      empty="no containers"
      {...(cut
        ? { state: 'failed', word: 'cut off' }
        : kubeletActed(sim, node)
          ? { state: 'active', word: 'kubelet acts' }
          : {})}
    >
      {s.containers
        .filter((c) => c.node === node)
        .map((c) => (
          <Token key={c.pod} id={`container-${c.pod}`} from={`pod-${c.pod}`}>
            container of <strong>{c.pod}</strong>
          </Token>
        ))}
    </Place>
  )
}

/** Top to bottom: the write, the stored state, who compares it, and what really runs. */
function ClusterScene({ sim, still }: { sim: ClusterSim; still: boolean }) {
  const s = sim.state
  return (
    <Scene still={still}>
      <p className="viz__stage">Stored state · every write goes through the API server</p>
      <Place name="API server" kind="process" empty="no write in this step">
        {s.request && (
          <Token id="request" rev={sim.history.length}>
            {WHO[s.request.by]}: {s.request.text}
          </Token>
        )}
      </Place>
      <Store sim={sim} />
      <p className="viz__stage">Control plane · watch, compare, write</p>
      <div className="boxes">
        <Watcher sim={sim} actor="deployment-controller">
          {`Deployment ${s.deployment ?? '–'}, ReplicaSet ${s.replicaSet ?? '–'}`}
        </Watcher>
        <Watcher sim={sim} actor="replicaset-controller">
          {`wanted ${s.replicaSet ?? '–'}, found ${counted(s).length}`}
        </Watcher>
        <Watcher sim={sim} actor="scheduler">
          {`pods without a node: ${unscheduled(s).length}`}
        </Watcher>
        <Watcher sim={sim} actor="node-controller">
          {s.silent === null ? 'heartbeats arrive' : `node-2 silent for ${duration(s.silent)}`}
        </Watcher>
      </div>
      <p className="viz__stage">Nodes · what really runs</p>
      <div className="boxes">
        {NODES.map((node) => (
          <NodeBox key={node} sim={sim} node={node} />
        ))}
      </div>
    </Scene>
  )
}

function facts(s: ClusterState): Fact[] {
  return [
    { name: 'Deployment spec.replicas', value: String(s.deployment ?? 'none') },
    { name: 'ReplicaSet spec.replicas', value: String(s.replicaSet ?? 'none') },
    { name: 'Pods the ReplicaSet counts', value: String(counted(s).length) },
    { name: 'Pods marked for deletion', value: String(s.pods.filter((p) => p.deleting).length) },
    { name: 'node-2 Ready condition', value: s.ready },
    {
      name: 'node-2 last heartbeat',
      value: s.silent === null ? 'recent' : `${duration(s.silent)} ago`,
    },
  ]
}

export default function K8sReconcile() {
  const sim = useSim(machine)
  const s = sim.state
  const ready = readyPods(s)
  const panel = code(sim.history)

  return (
    <VisualFrame id="k8s-reconcile">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label="orders-api.yaml and the last command"
                lines={panel.lines}
                current={panel.current}
              />
              <Inspector
                label="What the control plane reads"
                facts={facts(s)}
                before={sim.before && facts(sim.before)}
              />
              <div className="readouts">
                <Readout value={String(s.deployment ?? 0)} label="replicas wanted" />
                <Readout
                  value={String(ready)}
                  label="pods ready"
                  tone={ready === (s.deployment ?? 0) ? 'good' : 'bad'}
                />
                <Readout value={String(s.containers.length)} label="containers really running" />
              </div>
              <p className="viz__note">
                Example names, shortened: pod b4x2k is orders-api-6c9d7f5b8-b4x2k. Times are the
                Kubernetes defaults.
              </p>
            </>
          }
        >
          <ClusterScene sim={sim} still={reducedMotion} />
          <SimPlayer sim={sim} />

          {s.prediction && (
            <Predict
              question={PREDICTIONS.question}
              options={PREDICTIONS.options}
              answer={PREDICTIONS.answer}
              prediction={s.prediction.value}
              onPredict={(value) => sim.send({ type: 'predict', value })}
              revealed={s.prediction.revealed}
              why={PREDICTIONS.why}
            />
          )}

          <SimActions
            sim={sim}
            label="Break it"
            actions={[
              { label: 'Delete a pod', event: { type: 'delete-pod' } },
              { label: 'Lose node-2', event: { type: 'lose-node' } },
              { label: 'Reconnect node-2', event: { type: 'reconnect-node' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Change what you want"
            actions={[
              { label: 'One replica more', event: { type: 'scale', by: 1 } },
              { label: 'One replica fewer', event: { type: 'scale', by: -1 } },
              { label: 'Apply the file', event: { type: 'apply' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}
