// Building and upgrading a cluster with kubeadm. Facts (Kubernetes 1.37 documentation):
// https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/create-cluster-kubeadm/
// https://kubernetes.io/docs/tasks/administer-cluster/kubeadm/adding-linux-nodes/ (24 h tokens)
// https://kubernetes.io/docs/tasks/administer-cluster/kubeadm/kubeadm-upgrade/
// https://kubernetes.io/releases/version-skew-policy/ (order, skew, drain before a minor upgrade)
// https://kubernetes.io/docs/tasks/configure-pod-container/static-pod/ (mirror pods)
// Node names, times and patch versions are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

// ---------- Bring up a cluster ----------

export const WORKERS = ['worker-1', 'worker-2'] as const
export type Worker = (typeof WORKERS)[number]

export interface BootState {
  init: boolean
  network: boolean
  joined: readonly Worker[]
  /** The token printed last is still valid. */
  token: boolean
  /** The last command and what it printed. */
  shell: readonly string[]
}
export type BootEvent =
  | { type: 'init' }
  | { type: 'network' }
  | { type: 'join'; node: Worker }
  | { type: 'day' }
  | { type: 'token' }

export const nodeReady = (s: BootState) => s.init && s.network

const BOOT: Machine<BootState, BootEvent> = {
  initial: { init: false, network: false, joined: [], token: false, shell: ['# no command yet'] },
  intro:
    'Three machines have a container runtime, kubelet and kubeadm. No cluster exists yet. Start one, or try a join first.',
  step(s, e) {
    switch (e.type) {
      case 'init':
        if (s.init) return null
        return {
          state: {
            ...s,
            init: true,
            token: true,
            shell: ['cp1$ sudo kubeadm init', 'initialized successfully'],
          },
          note: 'kubeadm wrote four static pod manifests, and the kubelet on cp1 started them. It also printed a token. cp1 is NotReady because no pod network exists.',
        }
      case 'network':
        if (s.network) return null
        if (!s.init)
          return {
            state: { ...s, shell: ['$ kubectl apply -f calico.yaml', 'connection refused'] },
            note: 'kubectl needs an API server, and none runs yet. Run kubeadm init first.',
          }
        return {
          state: {
            ...s,
            network: true,
            shell: ['$ kubectl apply -f calico.yaml', 'daemonset.apps/calico-node created'],
          },
          note: 'The plugin runs one pod on every node, and nodes with a pod network become Ready. CoreDNS can be placed now.',
        }
      case 'join': {
        if (s.joined.includes(e.node)) return null
        const command = `${e.node}$ sudo kubeadm join`
        if (!s.init)
          return {
            state: { ...s, shell: [command, 'cannot reach the API server'] },
            note: 'There is no cluster to join, and no token. Run kubeadm init on cp1 first.',
          }
        if (!s.token)
          return {
            state: { ...s, shell: [command, 'the token is not valid'] },
            note: `The token is older than 24 hours, so the cluster does not accept ${e.node}. Nodes that joined earlier are not affected.`,
          }
        return {
          state: { ...s, joined: [...s.joined, e.node], shell: [command, 'joined the cluster'] },
          note: s.network
            ? `${e.node} joined. The network plugin starts its pod there, and the node becomes Ready.`
            : `${e.node} joined, but it is NotReady like cp1: joining does not install a pod network.`,
        }
      }
      case 'day':
        return s.token
          ? {
              state: { ...s, token: false, shell: ['# 25 hours later'] },
              note: 'The join token expired after 24 hours. The cluster itself runs on as before.',
            }
          : null
      case 'token':
        return s.init && !s.token
          ? {
              state: {
                ...s,
                token: true,
                shell: ['cp1$ sudo kubeadm token create \\', '  --print-join-command'],
              },
              note: 'A new token, printed as a complete join command. It is valid for the next 24 hours.',
            }
          : null
    }
  },
  next(s) {
    if (!s.init) return { type: 'init' }
    if (!s.network) return { type: 'network' }
    const node = WORKERS.find((w) => !s.joined.includes(w))
    if (!node) return null
    return s.token ? { type: 'join', node } : { type: 'token' }
  },
}

export const BOOTSTRAP = predictOnce(BOOT, {
  place: 'cluster',
  ask: (s) =>
    s.init
      ? null
      : {
          text: 'kubeadm init succeeds on cp1. What does kubectl get nodes show right after it?',
          options: ['cp1 Ready', 'cp1 NotReady', 'No nodes'],
          answer: 'cp1 NotReady',
          why: 'init registers the node but installs no pod network, and a node without one is not ready.',
        },
  decides: (e) => e.type === 'init',
})

// ---------- Static pods ----------

export interface StaticState {
  file: boolean
  deletes: number
}
export type StaticEvent = { type: 'delete' } | { type: 'move' } | { type: 'back' }

export const STATIC: Machine<StaticState, StaticEvent> = {
  initial: { file: true, deletes: 0 },
  intro: 'The kubelet reads the folder and runs etcd. The API server shows a copy of that pod.',
  step(s, e) {
    if (e.type === 'back')
      return s.file
        ? null
        : {
            state: { ...s, file: true },
            note: 'The kubelet found the file and started etcd again. This is also how you restart a static pod.',
          }
    if (!s.file) return null
    return e.type === 'delete'
      ? {
          state: { ...s, deletes: s.deletes + 1 },
          note: 'You deleted only the copy in the API. The container kept running, and the kubelet created the copy again.',
        }
      : {
          state: { ...s, file: false },
          note: 'The file is gone from the folder, so the kubelet stopped the container. Without etcd, the API server cannot read or write objects.',
        }
  },
  next: (s) => (s.file ? { type: 'move' } : { type: 'back' }),
}

// ---------- Token and hash ----------

export type JoinCase = 'good' | 'expired' | 'other'
export const JOIN: Record<JoinCase, { cluster: boolean | null; node: boolean; note: string }> = {
  good: {
    cluster: true,
    node: true,
    note: 'The hash matches the CA of this cluster, and the cluster knows the token. The node gets its own certificate and no longer needs the token.',
  },
  expired: {
    cluster: true,
    node: false,
    note: 'The address and the CA are right, but the cluster no longer knows this token. Create a new one on the control plane.',
  },
  other: {
    cluster: false,
    node: false,
    note: 'The CA of the server has another hash, so the node stops. It would otherwise trust a server that only pretends to be your cluster.',
  },
}

// ---------- Version skew ----------

export const API_MINOR = 37
export const KUBELETS = ['38', '37', '36', '35', '34', '33'] as const
export type Kubelet = (typeof KUBELETS)[number]
export function skew(kubelet: Kubelet): { ok: boolean; note: string } {
  const behind = API_MINOR - Number(kubelet)
  if (behind < 0)
    return {
      ok: false,
      note: 'The kubelet is newer than the API server. That is never supported, so the control plane is upgraded first.',
    }
  if (behind === 0)
    return { ok: true, note: 'The same version. This is the goal of every upgrade.' }
  return behind <= 3
    ? {
        ok: true,
        note: `The kubelet is ${behind} minor version${behind > 1 ? 's' : ''} older. That is supported, so workers can wait while the control plane moves on.`,
      }
    : {
        ok: false,
        note: `The kubelet is ${behind} minor versions older, and at most 3 are supported. Upgrade this node before the control plane goes further.`,
      }
}

// ---------- Upgrade ----------

export const NODES = ['cp1', 'worker-1', 'worker-2'] as const
export type NodeName = (typeof NODES)[number]
export type Minor = 36 | 37
export interface UpgradeState {
  api: Minor
  kubelet: Record<NodeName, Minor>
  cordoned: readonly NodeName[]
  /** Where the two orders-api pods run. */
  pods: readonly [NodeName, NodeName]
  command: string
  /** The last command was stopped by a rule. */
  stopped: boolean
}
export type UpgradeEvent =
  | { type: 'apply' }
  | { type: 'drain'; node: NodeName }
  | { type: 'kubelet'; node: NodeName }
  | { type: 'uncordon'; node: NodeName }

const otherWorker = (n: NodeName): NodeName => (n === 'worker-1' ? 'worker-2' : 'worker-1')

const UPGRADE_BASE: Machine<UpgradeState, UpgradeEvent> = {
  initial: {
    api: 36,
    kubelet: { cp1: 36, 'worker-1': 36, 'worker-2': 36 },
    cordoned: [],
    pods: ['worker-1', 'worker-2'],
    command: '# no command yet',
    stopped: false,
  },
  intro:
    'All parts run 1.36. The kubeadm package 1.37 is installed on every node. A disruption budget keeps two orders-api pods available. Choose a node and a command.',
  step(s, e) {
    const stop = (command: string, note: string) => ({
      state: { ...s, command, stopped: true },
      note,
    })
    const done = (command: string, change: Partial<UpgradeState>, note: string) => ({
      state: { ...s, ...change, command, stopped: false },
      note,
    })
    if (e.type === 'apply')
      return s.api === 37
        ? null
        : done(
            'kubeadm upgrade apply v1.37.4',
            { api: 37 },
            'The API server, controller manager, scheduler and etcd on cp1 are replaced one by one. The kubelet is a package of the machine, so it is still 1.36.',
          )
    const { node } = e
    const cordoned = s.cordoned.includes(node)
    switch (e.type) {
      case 'drain': {
        if (cordoned) return null
        const command = `kubectl drain ${node} \\\n  --ignore-daemonsets`
        const here = s.pods.filter((p) => p === node).length
        const target = otherWorker(node)
        if (here > 0 && s.cordoned.includes(target))
          return stop(
            command,
            `${target} is still cordoned, so the pods of ${node} have nowhere to go. The disruption budget blocks the eviction and drain waits. You stop it and uncordon ${node} again. Finish ${target} first.`,
          )
        return done(
          command,
          {
            cordoned: [...s.cordoned, node],
            pods: s.pods.map((p) => (p === node ? target : p)) as [NodeName, NodeName],
          },
          here > 0
            ? `${node} takes no new pods. New orders-api pods started on ${target}, and the old ones were evicted as the budget allowed.`
            : `${node} takes no new pods. No orders-api pod ran there, and DaemonSet pods stay.`,
        )
      }
      case 'kubelet': {
        if (s.kubelet[node] === 37) return null
        const command = `${node}: install kubelet 1.37`
        if (s.api === 36)
          return stop(
            command,
            'The API server is still 1.36, and a kubelet must never be newer. Upgrade the control plane first.',
          )
        if (!cordoned)
          return stop(
            command,
            `Pods still run on ${node}, or could be placed there. A minor upgrade of the kubelet needs a drained node.`,
          )
        return done(
          command,
          { kubelet: { ...s.kubelet, [node]: 37 } },
          `The kubelet on ${node} restarted as 1.37, and kubectl get nodes shows the new version. The node is still cordoned.`,
        )
      }
      case 'uncordon':
        return cordoned
          ? done(
              `kubectl uncordon ${node}`,
              { cordoned: s.cordoned.filter((n) => n !== node) },
              node === 'cp1'
                ? 'cp1 is back to normal. Its control-plane taint still keeps ordinary pods away.'
                : `${node} accepts new pods again. Pods that moved away do not come back by themselves.`,
            )
          : null
    }
  },
  next(s) {
    if (s.api === 36) return { type: 'apply' }
    // Finish a cordoned node before starting another one.
    const open = NODES.find((n) => s.cordoned.includes(n))
    if (open) return { type: s.kubelet[open] === 36 ? 'kubelet' : 'uncordon', node: open }
    const node = NODES.find((n) => s.kubelet[n] === 36)
    return node ? { type: 'drain', node } : null
  },
}

export const UPGRADE = predictOnce(UPGRADE_BASE, {
  place: 'cluster',
  ask: (s) =>
    s.api === 36
      ? {
          text: 'You run kubeadm upgrade apply on cp1. Which version does kubectl get nodes show for cp1 after it?',
          options: ['v1.36', 'v1.37', 'Nothing: cp1 has left'],
          answer: 'v1.36',
          why: 'The column shows the kubelet. apply replaces the control plane pods, not the kubelet package.',
        }
      : null,
  decides: (e) => e.type === 'apply',
})
