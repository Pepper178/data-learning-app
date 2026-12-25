// The scheduler places pods by their requests; at run time the kernel enforces limits and the
// kubelet evicts pods when the node runs short of memory. Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/ (throttling,
// OOM kills), .../concepts/workloads/pods/pod-qos/ (classes),
// .../concepts/scheduling-eviction/node-pressure-eviction/ (order: use above the request first,
// then priority, then the largest excess; the QoS class itself is not used), and in the source
// pkg/kubelet/eviction/helpers.go (rankMemoryPressure) and
// pkg/scheduler/framework/plugins/noderesources/fit.go ("Insufficient memory").
//
// Simplified on purpose:
// - Two nodes with 8 CPU and 32 GiB to give out, and an eviction threshold of 2 GiB. The
//   kubelet's default threshold is 100Mi. All sizes are example values.
// - Of all nodes that fit, the scheduler takes the one with the largest free share of CPU and
//   memory, like its default score. The real one also weighs other things.
// - All pods have the same priority. Memory use jumps in one step.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const NODES = ['node-1', 'node-2'] as const
export type NodeName = (typeof NODES)[number]
export const NODE = { cpu: 8, gib: 32 } as const
/** The kubelet evicts when less than this is free. */
export const THRESHOLD_GIB = 2

export interface Amount {
  cpu: number
  gib: number
}

export type Qos = 'Guaranteed' | 'Burstable' | 'BestEffort'

/** The class Kubernetes derives for a pod with one container; null means not set. */
export function qos(requests: Amount | null, limits: Amount | null): Qos {
  if (!requests && !limits) return 'BestEffort'
  const same = requests && limits && requests.cpu === limits.cpu && requests.gib === limits.gib
  return same ? 'Guaranteed' : 'Burstable'
}

export interface Pod {
  name: string
  requests: Amount | null
  limits: Amount | null
  /** Cores its threads want, and memory it holds. */
  wants: Amount
  node: NodeName | null
  /** Unschedulable: the scheduler looked and found no node. */
  status: 'new' | 'unschedulable' | 'running' | 'oom-killed' | 'evicted'
  restarts: number
}

export interface Memory {
  name: string
  request: number
  use: number
}

/** The order in which the kubelet evicts pods of equal priority when memory runs short. */
export function evictionOrder<T extends Memory>(pods: readonly T[]): T[] {
  const excess = (p: T) => p.use - p.request
  return pods.toSorted(
    (a, b) => Number(excess(b) > 0) - Number(excess(a) > 0) || excess(b) - excess(a),
  )
}

export interface State {
  pods: readonly Pod[]
  /** kubectl output about the last thing that happened. */
  output: readonly string[]
}

export type Event =
  | { type: 'schedule' }
  | { type: 'resize' }
  | { type: 'fill' }
  | { type: 'exec-memory' }
  | { type: 'exec-cpu' }
  | { type: 'oom-kill' }
  | { type: 'restart' }
  | { type: 'evict' }

const EXEC = { requests: { cpu: 2, gib: 8 }, limits: { cpu: 4, gib: 16 } }
const EXEC_USE: Amount = { cpu: 1, gib: 7 }
export const TRINO = 'trino-worker'
export const NOTEBOOK = 'notebook'
export const EXECUTOR = 'spark-exec-1'

const pod = (name: string, requests: Amount | null, limits: Amount | null, wants: Amount): Pod => ({
  name,
  requests,
  limits,
  wants,
  node: null,
  status: 'new',
  restarts: 0,
})

const PODS: readonly Pod[] = [
  pod('postgres', { cpu: 2, gib: 12 }, { cpu: 2, gib: 12 }, { cpu: 1, gib: 10 }),
  pod(EXECUTOR, EXEC.requests, EXEC.limits, EXEC_USE),
  pod('spark-exec-2', EXEC.requests, EXEC.limits, EXEC_USE),
  pod(NOTEBOOK, null, null, { cpu: 1, gib: 4 }),
  pod(TRINO, { cpu: 4, gib: 24 }, { cpu: 4, gib: 24 }, { cpu: 2, gib: 12 }),
]
const SMALLER = 16

export const onNode = (s: State, node: NodeName) =>
  s.pods.filter((p) => p.node === node && (p.status === 'running' || p.status === 'oom-killed'))
const running = (s: State, node: NodeName) => onNode(s, node).filter((p) => p.status === 'running')
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

export function requested(s: State, node: NodeName): Amount {
  const pods = onNode(s, node)
  return {
    cpu: sum(pods.map((p) => p.requests?.cpu ?? 0)),
    gib: sum(pods.map((p) => p.requests?.gib ?? 0)),
  }
}

/** Memory a container really holds: the kernel gives it no more than its limit. */
export const heldGib = (p: Pod) => Math.min(p.wants.gib, p.limits?.gib ?? NODE.gib)
export const usedGib = (s: State, node: NodeName) => sum(running(s, node).map(heldGib))
/** CPU a container really gets: never more than its limit. */
export const cpuGiven = (p: Pod) => Math.min(p.wants.cpu, p.limits?.cpu ?? NODE.cpu)
export const throttled = (p: Pod) => p.status === 'running' && cpuGiven(p) < p.wants.cpu
const overLimit = (p: Pod) =>
  p.status === 'running' && p.limits !== null && p.wants.gib > p.limits.gib
export const pressure = (s: State) =>
  NODES.find((n) => NODE.gib - usedGib(s, n) < THRESHOLD_GIB) ?? null

const memory = (p: Pod) => ({ name: p.name, request: p.requests?.gib ?? 0, use: p.wants.gib })
export function victim(s: State): string | null {
  const node = pressure(s)
  return (node && evictionOrder(running(s, node).map(memory))[0]?.name) ?? null
}

const set = (s: State, name: string, change: Partial<Pod>, output: readonly string[]): State => ({
  pods: s.pods.map((p) => (p.name === name ? { ...p, ...change } : p)),
  output,
})
const find = (s: State, name: string) => s.pods.find((p) => p.name === name)

function schedule(s: State): Outcome<State> | null {
  const p = s.pods.find((q) => q.status === 'new')
  if (!p) return null
  const asks = p.requests ?? { cpu: 0, gib: 0 }
  const free = NODES.map((node) => {
    const taken = requested(s, node)
    return { node, cpu: NODE.cpu - taken.cpu, gib: NODE.gib - taken.gib }
  })
  const fits = free.filter((n) => n.cpu >= asks.cpu && n.gib >= asks.gib)
  const score = (n: Amount) => n.cpu / NODE.cpu + n.gib / NODE.gib
  const best = fits.toSorted((a, b) => score(b) - score(a))[0]
  const freeText = free.map((n) => `${n.node} has ${n.gib}Gi`).join(', ')
  if (!best)
    return {
      state: set(s, p.name, { status: 'unschedulable' }, [
        `kubectl describe pod ${p.name}`,
        'Status:  Pending',
        'Warning  FailedScheduling',
        `  0/${NODES.length} nodes are available:`,
        `  ${NODES.length} Insufficient memory.`,
      ]),
      note: `${p.name} requests ${asks.gib}Gi. Not yet requested by others: ${freeText}. No node fits, so the pod stays Pending. The nodes really use only ${NODES.map((n) => usedGib(s, n)).join(' and ')} GiB of ${NODE.gib}: the scheduler does not look at that.`,
    }
  return {
    state: set(s, p.name, { status: 'running', node: best.node }, [
      'kubectl get pods -o wide',
      `${p.name}  Running  ${best.node}`,
    ]),
    note: p.requests
      ? `The scheduler reads what ${p.name} requests: ${asks.cpu} CPU and ${asks.gib}Gi. It subtracts all requests from each node, and ${best.node} has the most left. The kubelet there starts the container.`
      : `${p.name} requests nothing, so it fits on any node, however full. The scheduler picks ${best.node}. Nothing is reserved for this pod.`,
  }
}

function step(s: State, e: Event): Outcome<State> | null {
  switch (e.type) {
    case 'schedule':
      return schedule(s)
    case 'resize': {
      if (find(s, TRINO)?.status !== 'unschedulable') return null
      return {
        state: set(s, TRINO, { status: 'new', requests: { cpu: 4, gib: SMALLER } }, [
          'kubectl apply -f trino-worker.yaml',
          '# requests: cpu "4", memory 16Gi',
        ]),
        note: `trino-worker really uses about 12 GiB, so you lower its request to ${SMALLER}Gi and create it again. The limit stays at 24Gi. Requests and limits now differ, so its class changes from Guaranteed to Burstable.`,
      }
    }
    case 'fill': {
      const p = find(s, NOTEBOOK)
      if (p?.status !== 'running' || !p.node || pressure(s) || s.pods.some(overLimit)) return null
      const free = NODE.gib - usedGib(s, p.node)
      return {
        state: set(s, NOTEBOOK, { wants: { ...p.wants, gib: p.wants.gib + free - 1 } }, [
          `kubectl describe node ${p.node}`,
          'MemoryPressure  True',
          '  KubeletHasInsufficientMemory',
        ]),
        note: `The notebook loads a large file. It has no limit, so it can take what is free: now ${p.wants.gib + free - 1} GiB. ${p.node} has 1 GiB left, less than the eviction threshold of ${THRESHOLD_GIB} GiB.`,
      }
    }
    case 'exec-memory': {
      const p = find(s, EXECUTOR)
      if (p?.status !== 'running' || overLimit(p) || pressure(s)) return null
      return {
        state: set(s, EXECUTOR, { wants: { ...p.wants, gib: EXEC.limits.gib + 1 } }, [
          'cat memory.max   # its cgroup',
          String(EXEC.limits.gib * 1024 ** 3),
        ]),
        note: `A skewed partition: ${EXECUTOR} asks the kernel for a ${EXEC.limits.gib + 1}th GiB. Its limit is ${EXEC.limits.gib}Gi, whatever the node still has free.`,
      }
    }
    case 'exec-cpu': {
      const p = find(s, EXECUTOR)
      if (p?.status !== 'running' || p.wants.cpu > EXEC_USE.cpu || overLimit(p)) return null
      return {
        state: set(s, EXECUTOR, { wants: { ...p.wants, cpu: 6 } }, [
          'cat cpu.stat     # its cgroup',
          'nr_periods    600',
          'nr_throttled  598',
        ]),
        note: `${EXECUTOR} now has work for 6 cores, but its limit is ${EXEC.limits.cpu}. The kernel pauses it for part of every 100 ms. It is slower, and it is not killed.`,
      }
    }
    case 'oom-kill': {
      const p = s.pods.find(overLimit)
      if (!p) return null
      return {
        state: set(s, p.name, { status: 'oom-killed', wants: { cpu: 0, gib: 0 } }, [
          `kubectl describe pod ${p.name}`,
          'Last State:  Terminated',
          '  Reason:    OOMKilled',
          '  Exit Code: 137',
        ]),
        note: `Memory cannot be taken back slowly like CPU time. The kernel kills the process: OOMKilled, exit code 137. The pod keeps its place and its reservation on ${p.node}.`,
      }
    }
    case 'restart': {
      const p = s.pods.find((q) => q.status === 'oom-killed')
      if (!p) return null
      const change = { status: 'running', wants: EXEC_USE, restarts: p.restarts + 1 } as const
      return {
        state: set(s, p.name, change, [
          'kubectl get pods',
          'NAME          STATUS   RESTARTS',
          `${p.name}  Running  ${p.restarts + 1}`,
        ]),
        note: `The kubelet starts the container again in the same pod, on the same node. The scheduler has nothing to do. If the partition is still too big, the same kill happens again.`,
      }
    }
    case 'evict': {
      const node = pressure(s)
      const p = s.pods.find((q) => q.name === victim(s))
      if (!node || !p) return null
      const m = memory(p)
      const others = running(s, node).filter((q) => q !== p)
      const safe = others.filter((q) => memory(q).use <= memory(q).request).map((q) => q.name)
      return {
        state: set(s, p.name, { status: 'evicted', node: null }, [
          `kubectl describe pod ${p.name}`,
          'Status:   Failed',
          'Reason:   Evicted',
          'Message:  The node was low on',
          '  resource: memory.',
        ]),
        note: `The kubelet on ${node} looks for pods that use more than they requested. ${p.name} is the furthest above: ${m.use} GiB used, ${m.request} requested. It is evicted.${safe.length > 0 ? ` Safe for now, because within their requests: ${safe.join(', ')}.` : ''}`,
      }
    }
  }
}

const machine: Machine<State, Event> = {
  initial: { pods: PODS, output: ['kubectl apply -f pods/'] },
  intro:
    'Five pods wait for a node, and both nodes are empty. Press Forward: the scheduler takes one pod at a time and compares its requests with what is left on each node.',
  step,
  next(s) {
    if (s.pods.some(overLimit)) return { type: 'oom-kill' }
    if (pressure(s)) return { type: 'evict' }
    if (s.pods.some((p) => p.status === 'oom-killed')) return { type: 'restart' }
    if (s.pods.some((p) => p.status === 'new')) return { type: 'schedule' }
    if (find(s, TRINO)?.status === 'unschedulable') return { type: 'resize' }
    if (find(s, NOTEBOOK)?.status === 'running') return { type: 'fill' }
    return null
  },
}

export const MACHINE: Machine<Asked<State>, Event | PredictEvent> = predictOnce(machine, {
  place: 'cluster',
  ask(s) {
    const node = pressure(s)
    const answer = victim(s)
    if (!node || !answer) return null
    return {
      text: `${node} is short of memory. Which pod does the kubelet evict?`,
      options: running(s, node).map((p) => p.name),
      answer,
      why: 'The kubelet first evicts pods that use more memory than they requested, the largest excess first. A pod that requests nothing is above its request with its first byte.',
    }
  },
  decides: (e) => e.type === 'evict',
})
