// Small views for "Requests, limits and where pods run". Facts: see k8s-requests-limits.ts, and
// https://docs.kernel.org/scheduler/sched-bwc.html (CPU quota per period; Kubernetes sets
// cpu.max to limit x 100 ms per 100 ms),
// https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/ and
// .../assign-pod-node/ (every rule must pass; a toleration does not attract).
// Pod names and memory use are example values.
import type { Machine } from '../kit/sim'
import { evictionOrder, qos, type Amount, type Qos } from './k8s-requests-limits'

// ---------- 1. A CPU limit pauses, a memory limit kills ----------

export const LIMIT = { cpu: 4, gib: 8 } as const
export const PERIOD_MS = 100

/** One 100 ms period of a container whose threads all want to run. */
export function quota(threads: number): { runsMs: number; pausedMs: number } {
  const runsMs = Math.min(PERIOD_MS, Math.round((LIMIT.cpu * PERIOD_MS) / threads))
  return { runsMs, pausedMs: PERIOD_MS - runsMs }
}

export const killed = (gib: number) => gib > LIMIT.gib

// ---------- 2. A node that is full on paper ----------

export const PAPER = { nodeGib: 32, pods: 8, useGib: 5, requests: [2, 4, 6, 8, 16] } as const

export function paper(requestGib: number) {
  const placed = Math.min(PAPER.pods, Math.floor(PAPER.nodeGib / requestGib))
  const requested = placed * requestGib
  const wanted = placed * PAPER.useGib
  const short = wanted > PAPER.nodeGib
  return {
    placed,
    pending: PAPER.pods - placed,
    requested,
    used: Math.min(wanted, PAPER.nodeGib),
    short,
    note: short
      ? `All ${placed} pods were placed, because on paper they need only ${requested} GiB. In use they want ${wanted} GiB, more than the node has: pods will be evicted or killed.`
      : requestGib <= PAPER.useGib + 1
        ? `The request is close to real use: ${placed} pods run with a little to spare. ${PAPER.pods - placed} are Pending, and they really do need another node.`
        : `${PAPER.pods - placed} pods are Pending on a node that uses ${wanted} of its ${PAPER.nodeGib} GiB. Each pod reserves ${requestGib} GiB and uses ${PAPER.useGib}.`,
  }
}

// ---------- 3. Who is evicted first ----------

export interface Tenant {
  name: string
  requests: Amount | null
  limits: Amount | null
  use: number
}

const TENANTS: readonly Tenant[] = [
  { name: 'kafka-0', requests: { cpu: 2, gib: 8 }, limits: { cpu: 2, gib: 8 }, use: 7 },
  { name: 'dbt-run', requests: { cpu: 1, gib: 6 }, limits: { cpu: 2, gib: 12 }, use: 5 },
  { name: 'csv-import', requests: { cpu: 1, gib: 2 }, limits: { cpu: 2, gib: 12 }, use: 8 },
  { name: 'debug-shell', requests: null, limits: null, use: 3 },
]

export interface EvictState {
  pods: readonly Tenant[]
  evicted: readonly Tenant[]
}
export interface EvictEvent {
  type: 'evict'
}

export const classOf = (t: Tenant): Qos => qos(t.requests, t.limits)
export const excess = (t: Tenant) => t.use - (t.requests?.gib ?? 0)
const asMemory = (t: Tenant) => ({ name: t.name, request: t.requests?.gib ?? 0, use: t.use })

export const EVICT: Machine<EvictState, EvictEvent> = {
  initial: { pods: TENANTS, evicted: [] },
  intro:
    'The node is short of memory. Compare what each pod uses with what it requested, then let the kubelet evict one.',
  step(s) {
    const first = evictionOrder(s.pods.map(asMemory))[0]
    const pod = s.pods.find((t) => t.name === first?.name)
    if (!pod || excess(pod) <= 0) return null
    const pods = s.pods.filter((t) => t !== pod)
    return {
      state: { pods, evicted: [...s.evicted, pod] },
      note:
        `${pod.name} (${classOf(pod)}) is evicted: it uses ${excess(pod)} GiB more than it requested, the largest excess here.` +
        (pods.some((t) => excess(t) > 0)
          ? ' A small BestEffort pod can come after a Burstable one that is far above its request.'
          : ' The pods that are left stay within their requests. They are last in line, whatever their class.'),
    }
  },
  next: () => ({ type: 'evict' }),
}

// ---------- 4. Labels attract, taints repel ----------

export type Rule = 'none' | 'selector' | 'toleration' | 'both'

export interface NodeInfo {
  name: string
  label: string
  tainted: boolean
}

export const POOL: readonly NodeInfo[] = [
  { name: 'node-1', label: 'disk=hdd', tainted: false },
  { name: 'node-2', label: 'disk=ssd', tainted: false },
  { name: 'gpu-1', label: 'disk=ssd', tainted: true },
]

/** Why the pod may not land on the node, or null when it may. */
export function refusal(rule: Rule, node: NodeInfo): string | null {
  if (node.tainted && rule !== 'toleration' && rule !== 'both') return 'taint not tolerated'
  if ((rule === 'selector' || rule === 'both') && node.label !== 'disk=ssd') return 'label differs'
  return null
}

const SELECTOR = ['  nodeSelector:', '    disk: ssd']
const TOLERATION = [
  '  tolerations:',
  '  - key: gpu',
  '    operator: Exists',
  '    effect: NoSchedule',
]
export const SPEC: Record<Rule, readonly string[]> = {
  none: ['spec:', '  # no placement rules'],
  selector: ['spec:', ...SELECTOR],
  toleration: ['spec:', ...TOLERATION],
  both: ['spec:', ...SELECTOR, ...TOLERATION],
}

export const RULE_NOTE: Record<Rule, string> = {
  none: 'Any node without a taint will do. gpu-1 repels the pod.',
  selector:
    'The label must match, so node-1 is out. gpu-1 has the right label, but its taint still repels the pod.',
  toleration:
    'The pod may now land on gpu-1, but nothing pulls it there: a toleration allows, it does not attract.',
  both: 'Both rules count: the label rules out node-1, and the toleration opens gpu-1. To use only gpu-1, select a label that only GPU nodes have.',
}
