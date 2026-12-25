// NetworkPolicies in namespace `data`, evaluated by the rules of Kubernetes. Checked against
// https://kubernetes.io/docs/concepts/services-networking/network-policies/ (1.38):
// - A pod is isolated for a direction as soon as any policy selects it for that direction, so an
//   allow rule alone already closes the pod to everybody else.
// - Then a connection passes if any of those policies allows it: rules add up, nothing denies.
// - Both ends decide: egress of the source and ingress of the target.
// - Without a network plugin that enforces them, policies have no effect.
// The label k8s-app=kube-dns is the one on CoreDNS pods in kube-system.
//
// Simplified on purpose: a blocked connection simply gets no answer (most plugins drop the
// packets), traffic from the pod's own node is left out, and CoreDNS has no policy of its own.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const PODS = ['airflow-worker', 'notebook', 'postgres'] as const
export type PodName = (typeof PODS)[number]
type Target = PodName | 'CoreDNS' | 'partner API'
type Direction = 'Ingress' | 'Egress'

export type PolicyId =
  | 'deny-all-ingress'
  | 'postgres-from-airflow'
  | 'deny-all-egress'
  | 'allow-dns'
  | 'airflow-to-postgres'

interface Policy {
  /** null: every pod in the namespace. */
  selects: PodName | null
  direction: Direction
  /** The other end and the port of each allow rule. */
  allows: readonly { peer: Target; port: number }[]
  says: string
  yaml: readonly string[]
}

const yaml = (name: string, spec: readonly string[]) => [
  'kind: NetworkPolicy',
  'metadata:',
  `  name: ${name}`,
  '  namespace: data',
  'spec:',
  ...spec,
]
const POSTGRES_PORT = ['    ports:', '    - {protocol: TCP, port: 5432}']

export const POLICIES: Record<PolicyId, Policy> = {
  'deny-all-ingress': {
    selects: null,
    direction: 'Ingress',
    allows: [],
    says: 'every pod · Ingress · allows nothing',
    yaml: yaml('deny-all-ingress', [
      '  podSelector: {}',
      '  policyTypes: [Ingress]',
      '  ingress: []',
    ]),
  },
  'postgres-from-airflow': {
    selects: 'postgres',
    direction: 'Ingress',
    allows: [{ peer: 'airflow-worker', port: 5432 }],
    says: 'postgres · Ingress · allows airflow-worker on 5432',
    yaml: yaml('postgres-from-airflow', [
      '  podSelector:',
      '    matchLabels: {app: postgres}',
      '  policyTypes: [Ingress]',
      '  ingress:',
      '  - from:',
      '    - podSelector:',
      '        matchLabels:',
      '          app: airflow-worker',
      ...POSTGRES_PORT,
    ]),
  },
  'deny-all-egress': {
    selects: null,
    direction: 'Egress',
    allows: [],
    says: 'every pod · Egress · allows nothing',
    yaml: yaml('deny-all-egress', ['  podSelector: {}', '  policyTypes: [Egress]', '  egress: []']),
  },
  'allow-dns': {
    selects: null,
    direction: 'Egress',
    allows: [{ peer: 'CoreDNS', port: 53 }],
    says: 'every pod · Egress · allows CoreDNS on 53',
    yaml: yaml('allow-dns', [
      '  podSelector: {}',
      '  policyTypes: [Egress]',
      '  egress:',
      '  - to:',
      '    - namespaceSelector: {}',
      '      podSelector:',
      '        matchLabels:',
      '          k8s-app: kube-dns',
      '    ports:',
      '    - {protocol: UDP, port: 53}',
      '    - {protocol: TCP, port: 53}',
    ]),
  },
  'airflow-to-postgres': {
    selects: 'airflow-worker',
    direction: 'Egress',
    allows: [{ peer: 'postgres', port: 5432 }],
    says: 'airflow-worker · Egress · allows postgres on 5432',
    yaml: yaml('airflow-to-postgres', [
      '  podSelector:',
      '    matchLabels:',
      '      app: airflow-worker',
      '  policyTypes: [Egress]',
      '  egress:',
      '  - to:',
      '    - podSelector:',
      '        matchLabels:',
      '          app: postgres',
      ...POSTGRES_PORT,
    ]),
  },
}
export const POLICY_IDS = Object.keys(POLICIES) as PolicyId[]

export type ConnectionId = 'airflow-postgres' | 'notebook-postgres' | 'airflow-partner'
export const CONNECTIONS: Record<ConnectionId, { from: PodName; to: Target; port: number }> = {
  'airflow-postgres': { from: 'airflow-worker', to: 'postgres', port: 5432 },
  'notebook-postgres': { from: 'notebook', to: 'postgres', port: 5432 },
  'airflow-partner': { from: 'airflow-worker', to: 'partner API', port: 443 },
}

export interface Rules {
  on: readonly PolicyId[]
  enforced: boolean
}

/** The policies that select this pod for this direction. One is enough to isolate it. */
export const selecting = ({ on }: Rules, pod: PodName, direction: Direction) =>
  on.filter((id) => {
    const p = POLICIES[id]
    return p.direction === direction && (p.selects === null || p.selects === pod)
  })

export interface Check {
  name: string
  passed: boolean
  why: string
}

const isPod = (t: Target): t is PodName => (PODS as readonly string[]).includes(t)

/** One end of a connection: open, allowed by a named policy, or not allowed by any. */
function end(rules: Rules, pod: PodName, direction: Direction, peer: Target, port: number) {
  if (!rules.enforced) return { passed: true, why: 'nothing enforces the policies' }
  const mine = selecting(rules, pod, direction)
  if (mine.length === 0) return { passed: true, why: `no ${direction} policy selects ${pod}` }
  const by = mine.find((id) => POLICIES[id].allows.some((a) => a.peer === peer && a.port === port))
  return by
    ? { passed: true, why: `allowed by ${by}` }
    : { passed: false, why: `${mine.join(', ')}: no rule allows it` }
}

/** The checks a connection by name goes through; it ends at the first one that fails. */
export function connect(rules: Rules, id: ConnectionId): Check[] {
  const { from, to, port } = CONNECTIONS[id]
  const checks: Check[] = [
    { name: '1. Look up the name', ...end(rules, from, 'Egress', 'CoreDNS', 53) },
    { name: `2. Leave ${from}`, ...end(rules, from, 'Egress', to, port) },
    isPod(to)
      ? { name: `3. Enter ${to}`, ...end(rules, to, 'Ingress', from, port) }
      : { name: `3. Reach the ${to}`, passed: true, why: 'outside the cluster, no policy there' },
  ]
  const failed = checks.findIndex((c) => !c.passed)
  return failed === -1 ? checks : checks.slice(0, failed + 1)
}
export const connects = (rules: Rules, id: ConnectionId) =>
  connect(rules, id).every((c) => c.passed)

/** Who may enter postgres, whatever they are allowed to send. */
export function postgresAccepts(rules: Rules): string {
  if (!rules.enforced || selecting(rules, 'postgres', 'Ingress').length === 0) return 'every pod'
  return end(rules, 'postgres', 'Ingress', 'airflow-worker', 5432).passed
    ? 'airflow-worker'
    : 'nobody'
}

export interface State extends Rules {
  /** The policy whose manifest is on the screen. */
  shown: PolicyId | null
  /** Connections tried since the last change; the last one is in the scene. */
  tried: readonly ConnectionId[]
}

export type Event =
  | { type: 'toggle'; policy: PolicyId }
  | { type: 'enforce'; on: boolean }
  | { type: 'try'; connection: ConnectionId }

const EFFECT: Record<PolicyId, string> = {
  'deny-all-ingress':
    'Its podSelector is empty, so it selects all three pods for Ingress. It allows nothing itself, so only what another policy allows may still enter.',
  'postgres-from-airflow':
    'It selects postgres and allows one source on one port. If another policy selects postgres too, the rules add up.',
  'deny-all-egress':
    'It selects all three pods for Egress and allows nothing itself. Even questions to the DNS server need a policy that allows them now.',
  'allow-dns':
    'It selects every pod for Egress and allows port 53 to CoreDNS in kube-system. Even alone it closes all other outgoing traffic.',
  'airflow-to-postgres':
    'It selects airflow-worker, the source. It opens the exit there; the entry to postgres is decided by the Ingress policies.',
}

function step(s: State, e: Event): Outcome<State> | null {
  switch (e.type) {
    case 'toggle': {
      const was = s.on.includes(e.policy)
      const on = POLICY_IDS.filter((id) => (id === e.policy ? !was : s.on.includes(id)))
      return {
        state: { ...s, on, shown: was ? s.shown : e.policy, tried: [] },
        note: !s.enforced
          ? `You ${was ? 'delete' : 'apply'} ${e.policy}. The API ${was ? 'removes' : 'stores'} it, but this network plugin does not enforce policies: nothing changes for the pods.`
          : was
            ? `You delete ${e.policy}. Pods that no other policy selects for ${POLICIES[e.policy].direction} are open again in that direction.`
            : `You apply ${e.policy}. ${EFFECT[e.policy]}`,
      }
    }
    case 'enforce':
      return e.on === s.enforced
        ? null
        : {
            state: { ...s, enforced: e.on, tried: [] },
            note: e.on
              ? 'The network plugin enforces policies again, as Calico and Cilium do.'
              : 'Now the cluster runs a network plugin without policy support, such as Flannel alone. The policies stay in the API, and nothing acts on them.',
          }
    case 'try': {
      const { from, to } = CONNECTIONS[e.connection]
      const checks = connect(s, e.connection)
      const last = checks.at(-1)
      return {
        state: { ...s, tried: [...s.tried.filter((c) => c !== e.connection), e.connection] },
        note:
          last && !last.passed
            ? `${from} does not reach the ${to === 'partner API' ? to : `${to} pod`}. It stops at "${last.name.slice(3)}": ${last.why}. ${checks.length === 1 ? 'The app reports an unknown host.' : 'The app waits until its timeout.'}`
            : `${from} reaches ${to === 'partner API' ? 'the ' : ''}${to}. All three checks pass. Answers on an open connection need no rule of their own.`,
      }
    }
  }
}

const machine: Machine<State, Event> = {
  initial: { on: [], enforced: true, shown: null, tried: [] },
  intro:
    'Namespace data has three pods and no policy. Press Forward to connect, then to add one policy after another. After each change, ask: which policy selects this pod, and does any of them allow this?',
  step,
  next(s) {
    const wanted: readonly ConnectionId[] =
      s.shown === 'postgres-from-airflow'
        ? ['airflow-postgres', 'notebook-postgres']
        : ['airflow-postgres']
    const open = wanted.find((c) => !s.tried.includes(c))
    if (open) return { type: 'try', connection: open }
    const policy = POLICY_IDS.find((id) => !s.on.includes(id))
    return policy ? { type: 'toggle', policy } : null
  },
}

const OUTCOMES = [
  'The name lookup fails',
  'It cannot leave airflow-worker',
  'It cannot enter postgres',
] as const
export const CONNECTED = 'It connects'

export const MACHINE: Machine<Asked<State>, Event | PredictEvent> = predictOnce(machine, {
  place: 'cluster',
  ask(s) {
    if (!s.on.includes('deny-all-egress') || s.tried.length > 0) return null
    const checks = connect(s, 'airflow-postgres')
    return {
      text: 'airflow-worker connects to postgres by its Service name. What happens?',
      options: [CONNECTED, ...OUTCOMES],
      answer: checks.at(-1)?.passed ? CONNECTED : (OUTCOMES[checks.length - 1] ?? CONNECTED),
      why: 'A connection by name needs three things in this order: egress to DNS, egress to the target, and ingress at the target.',
    }
  },
  decides: (e) => e.type === 'try' && e.connection === 'airflow-postgres',
})
