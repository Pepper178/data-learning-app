// A Deployment, its ReplicaSet and their pods as objects in etcd, and the controllers, the
// scheduler and the kubelets that act on them. Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/architecture/controller/ and .../architecture/nodes/,
// .../docs/reference/node/node-status/ (Ready = Unknown after 50 s without a heartbeat),
// .../concepts/scheduling-eviction/taint-and-toleration/ (tolerationSeconds = 300),
// .../concepts/workloads/controllers/replicaset/, .../workloads/pods/pod-termination/, and in
// the source pkg/controller/controller_utils.go (which pods count, which are deleted first)
// and pkg/controller/nodelifecycle/node_lifecycle_controller.go (pods marked not ready).
//
// Simplified on purpose:
// - Real controllers all run at once. Here one acts at a time, whichever has work first.
// - The scheduler picks the healthy node with the fewest pods of the app; the real one scores
//   more, such as free CPU and memory. Pods bind one by one; here one step binds them all.
// - Status updates of the Deployment and ReplicaSet are left out, as are Events.
// - Of the nodes, only node-2 can be lost, by a network cut: its containers keep running.
import type { History, Machine, Outcome } from '../kit/sim'

export const NODES = ['node-1', 'node-2', 'node-3'] as const
export type NodeName = (typeof NODES)[number]
export const LOST: NodeName = 'node-2'

export const APP = 'orders-api'
/** The label after a relabel: no selector matches it. */
export const DEBUG = 'orders-debug'
export const BARE = 'psql-client'
const BARE_ID = 90
export const FILE_REPLICAS = 3
export const MIN_REPLICAS = 1
export const MAX_REPLICAS = 6

/** Defaults: --node-monitor-grace-period, and tolerationSeconds of the unreachable taint. */
export const GRACE_S = 50
export const TOLERATION_S = 300

const HASH = '6c9d7f5b8'
const SUFFIXES = ['b4x2k', 'm7q9z', 't8w5c', 'h2v6n', 'k9d4r', 'z5f7g', 'c6p8l', 'x4j2s', 'w7n5t']

export interface Pod {
  /** Creation order; also the last part of its IP. */
  id: number
  /** Short name; the full one starts with the ReplicaSet's name. */
  name: string
  app: string
  /** True when its ownerReferences name the ReplicaSet. */
  owned: boolean
  /** spec.nodeName; null until the scheduler binds the pod. */
  node: NodeName | null
  phase: 'Pending' | 'Running'
  ready: boolean
  ip: string | null
  /** metadata.deletionTimestamp is set; kubectl shows Terminating. */
  deleting: boolean
}

/** A container that really runs, whatever the API server knows about it. */
export interface Container {
  pod: string
  node: NodeName
}

export type Actor =
  | 'you'
  | 'deployment-controller'
  | 'replicaset-controller'
  | 'scheduler'
  | 'node-controller'
  | 'kubelet'

export interface Prediction {
  /** undefined: not answered; null: skipped. */
  value?: string | null
  revealed: boolean
}

export interface ClusterState {
  /** spec.replicas of the Deployment; null before it exists. */
  deployment: number | null
  /** spec.replicas of its ReplicaSet. */
  replicaSet: number | null
  pods: readonly Pod[]
  containers: readonly Container[]
  /** Seconds since node-2's last heartbeat; null while it is connected. */
  silent: number | null
  /** The Ready condition of node-2 in the API; Unknown comes with the unreachable taints. */
  ready: 'True' | 'Unknown'
  /** Who sent the last write, and what it was. */
  request: { by: Actor; text: string } | null
  created: number
  prediction: Prediction | null
}

export type ClusterEvent =
  /** kubectl apply of the manifest, which says replicas: 3. */
  | { type: 'apply' }
  | { type: 'scale'; by: 1 | -1 }
  /** Deletes the app's oldest pod, or the named one. */
  | { type: 'delete-pod'; pod?: string }
  | { type: 'run-bare-pod' }
  /** Changes the label of the app's oldest pod, or changes it back. */
  | { type: 'relabel'; on: boolean }
  | { type: 'lose-node' }
  | { type: 'reconnect-node' }
  | { type: 'predict'; value: string | null }
  | { type: 'sync-deployment' }
  | { type: 'sync-replicaset' }
  | { type: 'schedule' }
  /** Kubelets start and stop containers to match the pods bound to their node. */
  | { type: 'run-containers' }
  | { type: 'report-status' }
  | { type: 'mark-unknown' }
  | { type: 'evict' }

const list = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function fullName(pod: string): string {
  return pod === BARE ? pod : `${APP}-${HASH}-${pod}`
}

/** The pods the ReplicaSet counts: its selector matches and they are not being deleted. */
export function counted(s: ClusterState): Pod[] {
  return s.pods.filter((p) => p.app === APP && !p.deleting)
}

export function readyPods(s: ClusterState): number {
  return counted(s).filter((p) => p.ready).length
}

/** Pods a Service with the selector app=orders-api sends traffic to, whoever owns them. */
export function endpoints(s: ClusterState): Pod[] {
  return s.pods.filter((p) => p.app === APP && p.ready)
}

export function unscheduled(s: ClusterState): Pod[] {
  return s.pods.filter((p) => p.node === null && !p.deleting)
}

const connected = (s: ClusterState, node: NodeName | null) =>
  node !== null && (node !== LOST || s.silent === null)
const runs = (s: ClusterState, p: Pod) => s.containers.some((c) => c.pod === p.name)

/** What the connected kubelets still have to change on their node. */
export function kubeletWork(s: ClusterState): { start: Pod[]; stop: Pod[] } {
  const mine = s.pods.filter((p) => connected(s, p.node))
  return {
    start: mine.filter((p) => !p.deleting && !runs(s, p)),
    stop: mine.filter((p) => p.deleting && runs(s, p)),
  }
}

function unreported(s: ClusterState): { started: Pod[]; gone: Pod[] } {
  const mine = s.pods.filter((p) => connected(s, p.node))
  return {
    started: mine.filter((p) => !p.deleting && p.phase === 'Pending' && runs(s, p)),
    gone: mine.filter((p) => p.deleting && !runs(s, p)),
  }
}

/** Pods whose ownership and label disagree: the ReplicaSet releases or adopts them. */
const mismatched = (s: ClusterState) =>
  s.pods.filter((p) => !p.deleting && p.owned !== (p.app === APP))

type Step = Outcome<ClusterState> | null

function withPods(
  s: ClusterState,
  names: readonly string[],
  change: Partial<Pod> | ((p: Pod) => Pod),
): readonly Pod[] {
  return s.pods.map((p) => {
    if (!names.includes(p.name)) return p
    return typeof change === 'function' ? change(p) : { ...p, ...change }
  })
}

const names = (pods: readonly Pod[]) => pods.map((p) => p.name)

function setReplicas(s: ClusterState, replicas: number, request: string, note: string): Step {
  return {
    state: { ...s, deployment: replicas, request: { by: 'you', text: request }, prediction: null },
    note,
  }
}

function apply(s: ClusterState): Step {
  if (s.deployment === FILE_REPLICAS) return null
  return s.deployment === null
    ? setReplicas(
        s,
        FILE_REPLICAS,
        `POST deployments/${APP}`,
        `kubectl sends the manifest to the API server, which validates it and stores it in etcd. Nothing runs yet: so far, 3 replicas is only a stored wish.`,
      )
    : setReplicas(
        s,
        FILE_REPLICAS,
        `PATCH deployments/${APP}`,
        `kubectl apply compares the file with the live object: the file says 3, the object says ${s.deployment}. It writes 3, and the earlier scaling is undone.`,
      )
}

function scale(s: ClusterState, by: 1 | -1): Step {
  if (s.deployment === null) return null
  const to = s.deployment + by
  if (to < MIN_REPLICAS || to > MAX_REPLICAS) return null
  return setReplicas(
    s,
    to,
    `PATCH deployments/${APP}/scale`,
    `kubectl scale changes one number: the Deployment now says ${to} replicas. The file in Git still says ${FILE_REPLICAS}. No pod has changed yet.`,
  )
}

/** Sets deletionTimestamp; an unscheduled pod has no kubelet to wait for and goes at once. */
function markDeleted(s: ClusterState, pods: readonly Pod[]): readonly Pod[] {
  const gone = names(pods.filter((p) => p.node === null))
  return withPods(s, names(pods), { deleting: true, ready: false }).filter(
    (p) => !gone.includes(p.name),
  )
}

function deletePod(s: ClusterState, name: string | undefined): Step {
  const pod = name === undefined ? counted(s)[0] : s.pods.find((p) => p.name === name)
  if (!pod || pod.deleting) return null
  return {
    state: {
      ...s,
      pods: markDeleted(s, [pod]),
      request: { by: 'you', text: `DELETE pods/${pod.name}` },
      prediction: null,
    },
    note:
      pod.node === null
        ? `Pod ${pod.name} has no node yet, so the API server removes the object at once.`
        : `The API server marks pod ${pod.name} for deletion: kubectl shows Terminating. Its container still runs until the kubelet on ${pod.node} stops it.`,
  }
}

function runBarePod(s: ClusterState): Step {
  if (s.pods.some((p) => p.name === BARE)) return null
  const pod: Pod = { ...newPod(BARE_ID), name: BARE, app: BARE, owned: false }
  return {
    state: { ...s, pods: [...s.pods, pod], request: { by: 'you', text: `POST pods/${BARE}` } },
    note: `You create pod ${BARE} directly. It has no owner: no controller counts it.`,
  }
}

function relabel(s: ClusterState, on: boolean): Step {
  const already = s.pods.find((p) => p.app === DEBUG && !p.deleting)
  const pod = on ? counted(s)[0] : already
  if (!pod || (on && already)) return null
  return {
    state: {
      ...s,
      pods: withPods(s, [pod.name], { app: on ? DEBUG : APP }),
      request: { by: 'you', text: `PATCH pods/${pod.name}` },
      prediction: null,
    },
    note: on
      ? `Pod ${pod.name} now has app=${DEBUG}. Its container keeps running, but the selector app=${APP} no longer matches it.`
      : `Pod ${pod.name} has app=${APP} again, so the selector matches it.`,
  }
}

function syncDeployment(s: ClusterState): Step {
  if (s.deployment === null || s.deployment === s.replicaSet) return null
  const first = s.replicaSet === null
  return {
    state: {
      ...s,
      replicaSet: s.deployment,
      request: {
        by: 'deployment-controller',
        text: `${first ? 'POST' : 'PUT'} replicasets/${APP}-${HASH}`,
      },
    },
    note: first
      ? `The Deployment controller watches Deployments and is told about the new one. It has no ReplicaSet, so the controller writes one with ${plural(s.deployment, 'replica')}.`
      : `The Deployment controller sees ${s.deployment} wanted and ${s.replicaSet} in the ReplicaSet. It writes ${s.deployment} into the ReplicaSet and creates no pod itself.`,
  }
}

function newPod(index: number): Pod {
  const suffix = SUFFIXES[index % SUFFIXES.length] ?? ''
  const round = Math.floor(index / SUFFIXES.length)
  return {
    id: index,
    name: round === 0 ? suffix : `${suffix.slice(0, 4)}${round + 1}`,
    app: APP,
    owned: true,
    node: null,
    phase: 'Pending',
    ready: false,
    ip: null,
    deleting: false,
  }
}

/** Unassigned, pending and not-ready pods go first, then those sharing a node, then the newest. */
function surplus(s: ClusterState, count: number): Pod[] {
  const pods = counted(s)
  const shared = (p: Pod) => pods.filter((q) => q.node === p.node && q.ready).length
  const rank = (p: Pod) => [
    p.node === null ? 0 : 1,
    p.phase === 'Pending' ? 0 : 1,
    p.ready ? 1 : 0,
    -shared(p),
    -pods.indexOf(p),
  ]
  return pods
    .toSorted((a, b) => {
      const [x, y] = [rank(a), rank(b)]
      return x.map((v, i) => v - (y[i] ?? 0)).find((d) => d !== 0) ?? 0
    })
    .slice(0, count)
}

function syncReplicaSet(s: ClusterState): Step {
  if (s.replicaSet === null) return null
  const have = counted(s).length
  const diff = s.replicaSet - have
  const wrong = mismatched(s)
  if (diff === 0 && wrong.length === 0) return null

  const released = wrong.filter((p) => p.owned)
  const adopted = wrong.filter((p) => !p.owned)
  const claimed: ClusterState = {
    ...s,
    pods: withPods(s, names(wrong), (p) => ({ ...p, owned: !p.owned })),
  }
  const claim =
    (released.length > 0
      ? `The ReplicaSet controller releases ${list(names(released))}, which its selector no longer matches. `
      : '') +
    (adopted.length > 0
      ? `The ReplicaSet controller adopts ${list(names(adopted))}, which matches its selector and has no owner. `
      : '')
  const compare = `The ReplicaSet controller compares: ${s.replicaSet} wanted, ${have} found. `
  const request = (text: string) => ({ by: 'replicaset-controller' as const, text })

  if (diff > 0) {
    const pods = Array.from({ length: diff }, (_, i) => newPod(s.created + i))
    const replaces = s.prediction !== null && s.silent !== null && s.silent > GRACE_S
    return {
      state: {
        ...claimed,
        pods: [...claimed.pods, ...pods],
        created: s.created + diff,
        request: request(`POST pods${diff > 1 ? ` (${diff} times)` : ''}`),
        prediction: replaces && s.prediction ? { ...s.prediction, revealed: true } : s.prediction,
      },
      note: `${claim}${compare}It creates ${plural(diff, 'pod object')}: ${list(names(pods))}. ${diff === 1 ? 'It is' : 'They are'} Pending, with no node.`,
    }
  }
  if (diff < 0) {
    const extra = surplus(claimed, -diff)
    return {
      state: {
        ...claimed,
        pods: markDeleted(claimed, extra),
        request: request(`DELETE pods/${list(names(extra))}`),
      },
      note: `${claim}${compare}It deletes ${plural(-diff, 'pod')}: ${list(names(extra))}. Pods that are not ready go first, then pods that share a node, then the newest.`,
    }
  }
  return {
    state: { ...claimed, request: request(`PATCH pods/${names(wrong)[0]}`) },
    note: claim.trim(),
  }
}

function schedule(s: ClusterState): Step {
  const waiting = unscheduled(s)
  if (waiting.length === 0) return null
  // The scheduler knows only what the API says: a silent node still counts until it is tainted.
  const nodes = NODES.filter((n) => n !== LOST || s.ready === 'True')
  let pods = s.pods
  const placed: string[] = []
  for (const pod of waiting) {
    const load = (n: NodeName) => pods.filter((p) => p.node === n && !p.deleting).length
    const node = nodes.toSorted((a, b) => load(a) - load(b))[0]
    if (!node) return null
    pods = pods.map((p) => (p.name === pod.name ? { ...p, node } : p))
    placed.push(`${pod.name} to ${node}`)
  }
  return {
    state: {
      ...s,
      pods,
      request: {
        by: 'scheduler',
        text: `POST pods/${waiting.length === 1 ? waiting[0]?.name : '…'}/binding`,
      },
    },
    note:
      `The scheduler looks for pods without a node and binds ${list(placed)}. It only writes the node's name into the pod; it starts nothing.` +
      (s.silent !== null && s.ready === 'Unknown' ? ' It skips node-2, which is tainted.' : ''),
  }
}

function runContainers(s: ClusterState): Step {
  const { start, stop } = kubeletWork(s)
  if (start.length + stop.length === 0) return null
  const stopped = names(stop)
  const started = start.flatMap((p) => (p.node ? [{ pod: p.name, node: p.node }] : []))
  const nodes = NODES.filter((n) => [...start, ...stop].some((p) => p.node === n))
  const does = (verb: string, pods: Pod[]) =>
    pods.length > 0 ? [`${verb} ${list(names(pods))}`] : []
  return {
    state: {
      ...s,
      containers: [...s.containers.filter((c) => !stopped.includes(c.pod)), ...started],
      // Reading the API and acting on the node writes nothing to etcd.
      request: null,
    },
    note:
      `${nodes.length === 1 ? 'The kubelet' : 'The kubelets'} on ${list(nodes)} ${nodes.length === 1 ? 'sees' : 'see'} the change to their pods and ${list([...does('start', start), ...does('stop', stop)])}. ` +
      (stop.length > 0
        ? 'Stopping means SIGTERM, then SIGKILL after 30 s by default.'
        : 'The API still says Pending: nobody has reported back yet.'),
  }
}

function reportStatus(s: ClusterState): Step {
  const { started, gone } = unreported(s)
  if (started.length + gone.length === 0) return null
  const pods = withPods(s, names(started), (p) => ({
    ...p,
    phase: 'Running',
    ready: true,
    ip: `10.244.${NODES.indexOf(p.node ?? LOST) + 1}.${p.id + 4}`,
  })).filter((p) => !gone.some((g) => g.name === p.name))
  const state: ClusterState = {
    ...s,
    pods,
    request: {
      by: 'kubelet',
      text: started.length > 0 ? 'PATCH pods/…/status' : 'DELETE pods/…',
    },
  }
  const settled = machineNext(state) === null
  return {
    state,
    note:
      (started.length > 0
        ? `Status report: ${list(names(started))} ${started.length === 1 ? 'is' : 'are'} Running and ready. `
        : '') +
      (gone.length > 0
        ? `The containers of ${list(names(gone))} have stopped, so the pod object is removed. `
        : '') +
      (settled
        ? `${s.deployment === null ? '' : `Wanted ${s.deployment}, ready ${readyPods(state)}. `}The loops keep watching: change something and see who notices.`
        : ''),
  }
}

function loseNode(s: ClusterState): Step {
  if (s.deployment === null || s.silent !== null) return null
  const settled = machineNext(s) === null
  const affected = counted(s).some((p) => p.node === LOST)
  return {
    state: {
      ...s,
      silent: 0,
      request: null,
      prediction: settled && affected ? { revealed: false } : null,
    },
    note: 'node-2 drops off the network. Its containers keep running, but its kubelet cannot send heartbeats. Nothing in etcd changes: a cut cable and a dead machine look the same from here.',
  }
}

function reconnectNode(s: ClusterState): Step {
  if (s.silent === null) return null
  return {
    state: {
      ...s,
      silent: null,
      ready: 'True',
      pods: s.pods.map((p) =>
        p.node === LOST && p.phase === 'Running' && !p.deleting ? { ...p, ready: true } : p,
      ),
      request: { by: 'kubelet', text: `PATCH nodes/${LOST}/status` },
      prediction: s.prediction?.revealed ? s.prediction : null,
    },
    note:
      'node-2 is back. Its kubelet sends heartbeats, so the node is Ready and has no unreachable taint. ' +
      (s.pods.some((p) => p.node === LOST && p.deleting)
        ? 'It also learns which of its pods were deleted meanwhile.'
        : 'No pod was evicted, so its pods simply go on.'),
  }
}

function markUnknown(s: ClusterState): Step {
  if (s.silent === null || s.ready === 'Unknown') return null
  return {
    state: {
      ...s,
      silent: GRACE_S,
      ready: 'Unknown',
      pods: s.pods.map((p) => (p.node === LOST ? { ...p, ready: false } : p)),
      request: { by: 'node-controller', text: `PATCH nodes/${LOST}/status` },
    },
    note: `About ${GRACE_S} s without a heartbeat. The node controller sets node-2 to Ready = Unknown, taints it as unreachable and marks its pods not ready. The pods are not deleted, so the ReplicaSet still counts them.`,
  }
}

function evict(s: ClusterState): Step {
  const pods = s.pods.filter((p) => p.node === LOST && !p.deleting)
  if (s.ready !== 'Unknown' || pods.length === 0) return null
  return {
    state: {
      ...s,
      silent: GRACE_S + TOLERATION_S,
      pods: markDeleted(s, pods),
      request: { by: 'node-controller', text: `DELETE pods/${list(names(pods))}` },
    },
    note: `5 minutes later. Pods tolerate the unreachable taint for ${TOLERATION_S} s by default; that time is up, so ${list(names(pods))} ${pods.length === 1 ? 'is' : 'are'} marked for deletion. The object stays, Terminating, as no kubelet can confirm the stop.`,
  }
}

/** Every controller asks the same question: does what I read match what I want? */
function machineNext(s: ClusterState): ClusterEvent | null {
  if (s.prediction && !s.prediction.revealed && s.prediction.value === undefined) return null
  if (s.deployment !== null && s.deployment !== s.replicaSet) return { type: 'sync-deployment' }
  if (s.replicaSet !== null && (counted(s).length !== s.replicaSet || mismatched(s).length > 0))
    return { type: 'sync-replicaset' }
  if (unscheduled(s).length > 0) return { type: 'schedule' }
  const { started, gone } = unreported(s)
  if (started.length + gone.length > 0) return { type: 'report-status' }
  const { start, stop } = kubeletWork(s)
  if (start.length + stop.length > 0) return { type: 'run-containers' }
  if (s.silent !== null && s.ready === 'True') return { type: 'mark-unknown' }
  if (s.ready === 'Unknown' && s.pods.some((p) => p.node === LOST && !p.deleting))
    return { type: 'evict' }
  return null
}

export const machine: Machine<ClusterState, ClusterEvent> = {
  initial: {
    deployment: null,
    replicaSet: null,
    pods: [],
    containers: [],
    silent: null,
    ready: 'True',
    request: null,
    created: 0,
    prediction: null,
  },
  intro:
    'Three empty nodes and an empty store. Press Forward to apply the manifest, then follow each write: who made it, and who reacts to it.',

  step(s, e) {
    switch (e.type) {
      case 'apply':
        return apply(s)
      case 'scale':
        return scale(s, e.by)
      case 'delete-pod':
        return deletePod(s, e.pod)
      case 'run-bare-pod':
        return runBarePod(s)
      case 'relabel':
        return relabel(s, e.on)
      case 'lose-node':
        return loseNode(s)
      case 'reconnect-node':
        return reconnectNode(s)
      case 'predict':
        if (!s.prediction || s.prediction.value !== undefined) return null
        return {
          state: { ...s, prediction: { ...s.prediction, value: e.value } },
          note: 'Now step forward and watch the clock of node-2.',
        }
      case 'sync-deployment':
        return syncDeployment(s)
      case 'sync-replicaset':
        return syncReplicaSet(s)
      case 'schedule':
        return schedule(s)
      case 'run-containers':
        return runContainers(s)
      case 'report-status':
        return reportStatus(s)
      case 'mark-unknown':
        return markUnknown(s)
      case 'evict':
        return evict(s)
    }
  },

  next: (s) => (s.deployment === null && s.pods.length === 0 ? { type: 'apply' } : machineNext(s)),
}

/** Which part acts on an event; the learner's own events have none. */
export function actorOf(e: ClusterEvent | null): Actor | null {
  switch (e?.type) {
    case undefined:
    case 'predict':
    case 'lose-node':
      return null
    case 'sync-deployment':
      return 'deployment-controller'
    case 'sync-replicaset':
      return 'replicaset-controller'
    case 'schedule':
      return 'scheduler'
    case 'run-containers':
    case 'report-status':
    case 'reconnect-node':
      return 'kubelet'
    case 'mark-unknown':
    case 'evict':
      return 'node-controller'
    default:
      return 'you'
  }
}

export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return [minutes > 0 ? `${minutes} min` : '', rest > 0 || minutes === 0 ? `${rest} s` : '']
    .filter(Boolean)
    .join(' ')
}

export const PREDICTIONS = {
  question: "when does the replacement for node-2's pod get created?",
  options: ['Within a second', 'After about 50 s', 'After about 6 minutes'],
  answer: 'After about 6 minutes',
  why: `The node is Unknown after about ${GRACE_S} s, and its pods are evicted ${TOLERATION_S} s after that. Only then does the ReplicaSet count one pod too few. Check with kubectl get nodes and kubectl describe pod.`,
} as const

const MANIFEST = [
  'apiVersion: apps/v1',
  'kind: Deployment',
  'metadata:',
  `  name: ${APP}`,
  'spec:',
  `  replicas: ${FILE_REPLICAS}`,
  '  selector:',
  `    matchLabels: {app: ${APP}}`,
  '  template:',
  '    metadata:',
  `      labels: {app: ${APP}}`,
  '    spec:',
  '      containers:',
  '      - name: api',
  '        image: orders-api:1.4',
]

/** The manifest, and the command of the learner's last action, marked while it is the last event. */
export function code(history: History<ClusterState, ClusterEvent>): {
  lines: string[]
  current: number[]
} {
  const last = history.findLast(({ event }) => commandFor(event) !== null)
  const command = (last && commandFor(last.event)?.(last.state)) ?? APPLY
  const first = MANIFEST.length + 1
  return {
    lines: [...MANIFEST, '', ...command],
    current: last && last === history.at(-1) ? command.map((_, i) => first + i) : [],
  }
}

const APPLY = ['kubectl apply -f orders-api.yaml']

function commandFor(e: ClusterEvent): ((after: ClusterState) => string[]) | null {
  switch (e.type) {
    case 'apply':
      return () => APPLY
    case 'scale':
      return (s) => [`kubectl scale deploy/${APP} \\`, `  --replicas=${s.deployment}`]
    case 'delete-pod':
      return (s) => {
        const pod = s.request?.text.replace('DELETE pods/', '') ?? ''
        return ['kubectl delete pod \\', `  ${fullName(pod)}`]
      }
    default:
      return null
  }
}
