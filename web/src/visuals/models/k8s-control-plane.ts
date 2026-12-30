// High availability and access to the API server. Facts (Kubernetes 1.37 documentation):
// https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/ha-topology/
// https://kubernetes.io/docs/concepts/architecture/leases/ (one active scheduler)
// https://etcd.io/docs/current/faq/#what-is-failure-tolerance (majority, even sizes)
// https://kubernetes.io/docs/concepts/security/controlling-access/ (the three stages)
// https://kubernetes.io/docs/reference/access-authn-authz/rbac/
// Names are example values. The model leaves out the seconds a lease or an election takes.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export const quorum = (members: number) => Math.floor(members / 2) + 1
export const survives = (members: number) => members - quorum(members)

// ---------- Control plane nodes that fail ----------

export interface HaState {
  up: readonly boolean[]
  /** Index of the node whose scheduler holds the lease; null when nobody can hold it. */
  holder: number | null
  replicas: number
  result: 'saved' | 'failed' | null
  failedOnce: boolean
}
export type HaEvent = { type: 'toggle'; node: number } | { type: 'write' }

export const alive = (s: HaState) => s.up.filter(Boolean).length
export const hasQuorum = (s: HaState) => alive(s) >= quorum(s.up.length)

function haBase(size: number): Machine<HaState, HaEvent> {
  const need = quorum(size)
  return {
    initial: {
      up: Array.from({ length: size }, () => true),
      holder: 0,
      replicas: 2,
      result: null,
      failedOnce: false,
    },
    intro: `${size} control plane node${size > 1 ? 's' : ''}, each with an API server and an etcd member. A write needs ${need} of ${size} members. orders-api runs on workers.`,
    step(s, e) {
      if (e.type === 'write')
        return hasQuorum(s)
          ? {
              state: { ...s, replicas: s.replicas + 1, result: 'saved' },
              note: `${alive(s)} members run and ${need} are enough, so etcd saved the change. orders-api now has ${s.replicas + 1} replicas.`,
            }
          : {
              state: { ...s, result: 'failed', failedOnce: true },
              note: alive(s)
                ? `Only ${alive(s)} of ${size} members run, and a write needs ${need}. The change is refused. The ${s.replicas} running pods still answer customers.`
                : `No API server runs, so kubectl cannot connect. The ${s.replicas} running pods still answer customers.`,
            }
      if (e.node >= size) return null
      const up = s.up.map((on, i) => (i === e.node ? !on : on))
      const after = { ...s, up, result: null }
      const enough = hasQuorum(after)
      const keeps = s.holder !== null && up[s.holder]
      const holder = !enough ? null : keeps ? s.holder : up.indexOf(true)
      const moved = holder !== null && s.holder !== null && holder !== s.holder
      const name = `cp${e.node + 1}`
      return {
        state: { ...after, holder },
        note: up[e.node]
          ? `${name} is back, and its etcd member catches up. ${enough ? 'There is a majority, so the cluster accepts changes.' : `Still ${need - alive(after)} short of a majority.`}`
          : enough
            ? `${name} stopped. ${alive(after)} of ${size} members are still a majority.${moved ? ` The scheduler on cp${holder + 1} took over the lease.` : ''}`
            : `${name} stopped. ${alive(after)} of ${size} members are not a majority. Nothing can be saved, and no lease can be renewed.`,
      }
    },
    next(s) {
      if (s.replicas === 2 && !s.failedOnce) return { type: 'write' }
      if (!s.failedOnce)
        return hasQuorum(s) ? { type: 'toggle', node: s.up.indexOf(true) } : { type: 'write' }
      if (!hasQuorum(s)) return { type: 'toggle', node: s.up.indexOf(false) }
      return s.result === 'saved' ? null : { type: 'write' }
    },
  }
}

export const SIZES = ['1', '2', '3', '4', '5'] as const
export type Size = (typeof SIZES)[number]
const ha = (size: number) =>
  predictOnce(haBase(size), {
    place: 'cluster',
    ask: (s) =>
      alive(s) === size && !s.failedOnce && s.replicas > 2
        ? {
            text: `One of the ${size} control plane nodes stops. Can you still change the cluster?`,
            options: ['Yes', 'No'],
            answer: size - 1 >= quorum(size) ? 'Yes' : 'No',
            why: `The quorum of ${size} is ${quorum(size)}, and ${size - 1} would be left.`,
          }
        : null,
    decides: (e) => e.type === 'toggle',
  })
export const HA = {
  '1': ha(1),
  '2': ha(2),
  '3': ha(3),
  '4': ha(4),
  '5': ha(5),
} satisfies Record<Size, unknown>

// ---------- The lease ----------

export interface LeaseState {
  holder: 'cp1' | 'cp2' | null
  running: { cp1: boolean; cp2: boolean }
}
export type LeaseEvent = { type: 'stop' } | { type: 'expire' } | { type: 'start' }
export const LEASE: Machine<LeaseState, LeaseEvent> = {
  initial: { holder: 'cp1', running: { cp1: true, cp2: true } },
  intro:
    'Both controller managers run. cp1 renews the lease every few seconds, and cp2 watches it.',
  step(s, e) {
    switch (e.type) {
      case 'stop':
        return s.running.cp1 && s.holder === 'cp1'
          ? {
              state: { ...s, running: { cp1: false, cp2: true } },
              note: 'cp1 no longer renews the lease, but its name is still in it. For a short time nobody works.',
            }
          : null
      case 'expire':
        return !s.running.cp1 && s.holder === 'cp1'
          ? {
              state: { ...s, holder: 'cp2' },
              note: 'The lease ran out. cp2 wrote its own name into it and started to work.',
            }
          : null
      case 'start':
        return !s.running.cp1 && s.holder === 'cp2'
          ? {
              state: { ...s, running: { cp1: true, cp2: true } },
              note: 'cp1 runs again and finds a valid lease of cp2. It waits: the lease does not go back.',
            }
          : null
    }
  },
  next: (s) =>
    s.holder === 'cp1'
      ? s.running.cp1
        ? { type: 'stop' }
        : { type: 'expire' }
      : { type: 'start' },
}

// ---------- The three gates ----------

export type Call = 'expired' | 'norole' | 'quota' | 'fine'
export const GATES = ['Authentication', 'Authorization', 'Admission'] as const
export const CALLS: Record<Call, { stops: number; lines: readonly string[]; note: string }> = {
  expired: {
    stops: 0,
    lines: ['error: You must be logged in to', 'the server (Unauthorized)'],
    note: 'The server cannot tell who is calling, so it does not even look at permissions. The code is 401.',
  },
  norole: {
    stops: 1,
    lines: [
      'Error from server (Forbidden):',
      'pods is forbidden: User "lan"',
      'cannot create resource "pods"',
    ],
    note: 'The server knows that this is lan, but no rule allows the request. The code is 403, and the message names the user.',
  },
  quota: {
    stops: 2,
    lines: [
      'Error from server (Forbidden):',
      'pods "etl" is forbidden:',
      'exceeded quota: team-quota',
    ],
    note: 'lan may create pods, but this pod goes over the quota of the namespace. It also says Forbidden, so read the reason: a new role would not help.',
  },
  fine: {
    stops: 3,
    lines: ['pod/etl created'],
    note: 'All three gates passed, and the object was saved in etcd.',
  },
}

// ---------- RBAC ----------

export const REQUESTS = [
  { id: 'pods-bi', verb: 'list', resource: 'pods', namespace: 'bi' },
  { id: 'logs-bi', verb: 'get', resource: 'pods/log', namespace: 'bi' },
  { id: 'pods-sales', verb: 'list', resource: 'pods', namespace: 'sales' },
  { id: 'nodes', verb: 'list', resource: 'nodes', namespace: null },
] as const
export type Request = (typeof REQUESTS)[number]
export type RequestId = Request['id']
export const RESOURCES = ['pods', 'pods/log', 'nodes'] as const
export type Resource = (typeof RESOURCES)[number]
export type RoleKind = 'Role' | 'ClusterRole'
export type Binding = 'none' | 'RoleBinding' | 'ClusterRoleBinding'
export interface Rules {
  role: RoleKind
  resources: ReadonlySet<Resource>
  binding: Binding
}
export interface Answer {
  checks: readonly { text: string; ok: boolean }[]
  allowed: boolean
  why: string
}

/** The Role, the RoleBinding and the account all live in namespace bi. */
export function check(rules: Rules, r: Request): Answer {
  const checks: { text: string; ok: boolean }[] = []
  const fail = (why: string): Answer => ({ checks, allowed: false, why })
  const add = (text: string, ok: boolean) => {
    checks.push({ text, ok })
    return ok
  }
  if (!add('A binding names the account', rules.binding !== 'none'))
    return fail('No binding names the account, so the role helps nobody.')
  if (
    !add(
      'The binding may use this role',
      !(rules.role === 'Role' && rules.binding === 'ClusterRoleBinding'),
    )
  )
    return fail(
      'A ClusterRoleBinding can refer only to a ClusterRole. The API server refuses to create this one.',
    )
  const reach = rules.binding === 'ClusterRoleBinding'
  if (
    !add(
      r.namespace
        ? `The binding reaches namespace ${r.namespace}`
        : 'The binding reaches the whole cluster',
      reach || r.namespace === 'bi',
    )
  )
    return fail(
      r.namespace
        ? 'A RoleBinding works only in its own namespace, bi. This is true for a ClusterRole too.'
        : 'Nodes are in no namespace, so a RoleBinding cannot reach them.',
    )
  if (!add(`A rule lists ${r.resource}`, rules.resources.has(r.resource)))
    return fail(
      r.resource === 'pods/log'
        ? 'pods/log is a resource of its own. A rule for pods does not include it.'
        : `No rule of the role lists ${r.resource}.`,
    )
  return { checks, allowed: true, why: 'Binding, reach and rule all match, so the answer is yes.' }
}

export type Reach = 'role' | 'cluster-in-ns' | 'cluster'
export const REACH: Record<Reach, { namespaces: readonly string[]; note: string }> = {
  role: {
    namespaces: ['shop'],
    note: 'The role and the binding live in shop and work only there.',
  },
  'cluster-in-ns': {
    namespaces: ['shop'],
    note: 'The rules are written once for the cluster, but the binding is in shop. The reach is the same as with a Role.',
  },
  cluster: {
    namespaces: ['shop', 'billing', 'kube-system'],
    note: 'The binding has no namespace. The account can read pods everywhere, also in namespaces created later.',
  },
}
