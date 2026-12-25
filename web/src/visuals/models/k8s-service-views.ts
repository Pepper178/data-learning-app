// Small views for "Services, probes and rolling updates". Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/services-networking/service/ (stable cluster IP, ready
// endpoints), .../docs/reference/networking/virtual-ips/ (iptables mode picks a backend at
// random), .../docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
// (periodSeconds 10 and failureThreshold 3 by default),
// .../docs/concepts/workloads/controllers/deployment/#max-surge (surge rounds up, unavailable
// rounds down; both 0 after rounding becomes 1 unavailable, util/deployment_util.go), and
// .../docs/concepts/workloads/pods/disruptions/ and .../scheduling-eviction/api-eviction/
// (an eviction that breaks the budget gets 429). Names and IPs are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. A Service keeps its address, pods do not ----------

export const CLUSTER_IP = '10.96.14.20'
export interface Backend {
  name: string
  ip: string
  ready: boolean
}
export interface ServiceState {
  pods: readonly Backend[]
  made: number
  calls: number
  /** The pod that got the last call. */
  hit: string | null
}
export type ServiceEvent = { type: 'call' } | { type: 'replace' } | { type: 'ready' }

const SUFFIX = ['k2f', 'p9d', 'x4m', 'r7c', 'b3t', 'h8w', 'z6n', 'q5j']
const backend = (n: number, ready: boolean): Backend => ({
  name: `dq-api-${SUFFIX[n % SUFFIX.length]}`,
  ip: `10.244.${(n % 3) + 1}.${n + 21}`,
  ready,
})

export const SERVICE: Machine<ServiceState, ServiceEvent> = {
  initial: { pods: [backend(0, true), backend(1, true)], made: 2, calls: 0, hit: null },
  intro: `The Service dq-api has one address, ${CLUSTER_IP}, and two pods behind it. Call it, then replace a pod and compare the addresses.`,
  step(s, e) {
    const ready = s.pods.filter((p) => p.ready)
    switch (e.type) {
      case 'call': {
        const pod = ready[s.calls % ready.length]
        if (!pod) return null
        return {
          state: { ...s, calls: s.calls + 1, hit: pod.name },
          note: `The client calls ${CLUSTER_IP}. A rule on its node changes the target to a ready pod: ${pod.ip}. The client never sees that address.`,
        }
      }
      case 'replace': {
        const [old, ...rest] = s.pods
        if (!old || ready.length < s.pods.length) return null
        const fresh = backend(s.made, false)
        return {
          state: { ...s, pods: [...rest, fresh], made: s.made + 1, hit: null },
          note: `${old.name} is gone, and ${fresh.name} starts with another IP, ${fresh.ip}. It is not ready yet, so it gets no traffic. The Service address did not change.`,
        }
      }
      case 'ready':
        return ready.length === s.pods.length
          ? null
          : {
              state: { ...s, pods: s.pods.map((p) => ({ ...p, ready: true })), hit: null },
              note: 'The new pod is ready, so its IP joins the endpoints. No client had to change anything.',
            }
    }
  },
  next: () => ({ type: 'call' }),
}

// ---------- 2. Which probe does what ----------

export const FAILURES = 3
export const PERIOD_S = 10
export interface ProbeState {
  started: boolean
  ready: boolean
  restarts: number
}
export type ProbeEvent = { type: 'startup' } | { type: 'readiness' } | { type: 'liveness' }

export const PROBES: Machine<ProbeState, ProbeEvent> = {
  initial: { started: false, ready: false, restarts: 0 },
  intro:
    'The app loads its data for a minute. Until the startup probe has succeeded once, the other two probes do not run, so liveness cannot restart the container for being slow.',
  step(s, e) {
    if (e.type === 'startup')
      return s.started
        ? null
        : {
            state: { ...s, started: true, ready: true },
            note: 'The startup probe succeeds and is done. Now the readiness and liveness probes run. Readiness succeeds too, so the pod gets traffic.',
          }
    if (!s.started) return null
    if (e.type === 'readiness')
      return s.ready
        ? {
            state: { ...s, ready: false },
            note: `Readiness fails ${FAILURES} times in a row, ${PERIOD_S} s apart. The pod leaves the endpoints and keeps running: it can finish its work and come back.`,
          }
        : {
            state: { ...s, ready: true },
            note: 'Readiness succeeds once, and the pod is back in the endpoints. Nothing was restarted.',
          }
    return {
      state: { started: false, ready: false, restarts: s.restarts + 1 },
      note: `Liveness fails ${FAILURES} times in a row. The kubelet stops the container and starts it again: what it held in memory is lost, and startup begins anew.`,
    }
  },
  next: () => ({ type: 'startup' }),
}

// ---------- 3. What 25 % means for your number of replicas ----------

export function quarter(replicas: number) {
  const surge = Math.ceil(replicas * 0.25)
  const unavailable = Math.floor(replicas * 0.25)
  return { surge, unavailable, most: replicas + surge, least: replicas - unavailable }
}

// ---------- 4. A drain asks, the budget answers ----------

export const MIN_AVAILABLE = 2
export interface DrainPod {
  id: number
  /** null: Pending; the drained nodes take no pods. */
  node: number
  ready: boolean
}
export interface DrainState {
  pods: readonly DrainPod[]
  drained: readonly number[]
  made: number
}
export type DrainEvent = { type: 'evict' } | { type: 'ready' }
export const DRAIN_NODES = [1, 2, 3] as const

const available = (s: DrainState) => s.pods.filter((p) => p.ready).length
/** The next node the admin wants to empty: node-1, then node-2. */
export const draining = (s: DrainState) =>
  [1, 2].find((n) => s.pods.some((p) => p.node === n) || !s.drained.includes(n)) ?? null

export const DRAIN: Machine<DrainState, DrainEvent> = {
  initial: {
    pods: DRAIN_NODES.map((node) => ({ id: node - 1, node, ready: true })),
    drained: [],
    made: 3,
  },
  intro: `Three kafka-connect pods, and a budget with minAvailable ${MIN_AVAILABLE}. An admin wants to empty node-1 and then node-2.`,
  step(s, e) {
    if (e.type === 'ready')
      return available(s) === s.pods.length
        ? null
        : {
            state: { ...s, pods: s.pods.map((p) => ({ ...p, ready: true })) },
            note: 'The replacement is ready, so 3 pods are available again. The budget now has room for one eviction.',
          }
    const node = draining(s)
    if (node === null) return null
    const pod = s.pods.find((p) => p.node === node)
    if (!pod) return null
    const drained = s.drained.includes(node) ? s.drained : [...s.drained, node]
    if (available(s) - 1 < MIN_AVAILABLE)
      return {
        state: { ...s, drained },
        note: `kubectl drain asks to evict connect-${pod.id} from node-${node}. Only ${available(s)} pods are available and ${MIN_AVAILABLE} must stay, so the API server answers 429. drain waits and asks again.`,
      }
    return {
      state: {
        pods: [...s.pods.filter((p) => p !== pod), { id: s.made, node: 3, ready: false }],
        drained,
        made: s.made + 1,
      },
      note: `connect-${pod.id} may go: ${available(s) - 1} of 3 pods stay available, and the budget asks for ${MIN_AVAILABLE}. Its replacement connect-${s.made} starts on node-3 and is not ready yet.`,
    }
  },
  next: () => ({ type: 'evict' }),
}
