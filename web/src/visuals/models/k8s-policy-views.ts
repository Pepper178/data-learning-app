// Small views for "Network policies between pods". Facts: see k8s-network-policy.ts and
// https://kubernetes.io/docs/concepts/services-networking/network-policies/ (the four kinds of
// from entries, the default of policyTypes, policies without an enforcing plugin).
// Pod and namespace names are example values.
import type { Machine } from '../kit/sim'

// ---------- 2. What a from entry matches ----------

export type From = 'pod' | 'namespace' | 'both' | 'either'
export interface Client {
  namespace: 'data' | 'bi'
  app: 'metabase' | 'jupyter'
}
export const CLIENTS: readonly Client[] = [
  { namespace: 'data', app: 'metabase' },
  { namespace: 'data', app: 'jupyter' },
  { namespace: 'bi', app: 'metabase' },
  { namespace: 'bi', app: 'jupyter' },
]
const TARGET_NAMESPACE = 'data'

/** A podSelector alone looks only in the policy's own namespace. */
export function mayEnter(from: From, c: Client): boolean {
  const byPod = c.app === 'metabase' && c.namespace === TARGET_NAMESPACE
  const byNamespace = c.namespace === 'bi'
  switch (from) {
    case 'pod':
      return byPod
    case 'namespace':
      return byNamespace
    case 'both':
      return byNamespace && c.app === 'metabase'
    case 'either':
      return byPod || byNamespace
  }
}

const POD = (first: boolean) => [
  `${first ? '-' : ' '} podSelector:`,
  '    matchLabels: {app: metabase}',
]
const NAMESPACE = ['- namespaceSelector:', '    matchLabels: {team: bi}']
export const FROM_YAML: Record<From, readonly string[]> = {
  pod: ['from:', ...POD(true)],
  namespace: ['from:', ...NAMESPACE],
  both: ['from:', ...NAMESPACE, ...POD(false)],
  either: ['from:', ...NAMESPACE, ...POD(true)],
}
export const FROM_NOTE: Record<From, string> = {
  pod: 'A podSelector alone means: pods with this label in the namespace of the policy, here data.',
  namespace: 'A namespaceSelector alone lets in every pod of the matching namespaces.',
  both: 'One entry, one dash: the namespace and the pod label must both match.',
  either: 'Two entries, two dashes: one match is enough. A single character changed who gets in.',
}

// ---------- 3. A default for pods nobody thought of ----------

export interface DenyState {
  deny: boolean
  pods: readonly { name: string; allowed: string | null }[]
}
export type DenyEvent = { type: 'deny' } | { type: 'deploy' } | { type: 'allow' }
const NEW_POD = 'superset'

export const isolated = (s: DenyState, pod: DenyState['pods'][number]) =>
  s.deny || pod.allowed !== null

export const DENY: Machine<DenyState, DenyEvent> = {
  initial: { deny: false, pods: [{ name: 'clickhouse', allowed: 'metabase' }] },
  intro:
    'Somebody wrote a policy for clickhouse and for nothing else. Deploy a new app and see who can connect to it.',
  step(s, e) {
    const added = s.pods.find((p) => p.name === NEW_POD)
    switch (e.type) {
      case 'deny':
        return s.deny
          ? null
          : {
              state: { ...s, deny: true },
              note: 'deny-all-ingress selects every pod in the namespace, also pods that are created later. clickhouse still accepts metabase: policies add up.',
            }
      case 'deploy':
        return added
          ? null
          : {
              state: { ...s, pods: [...s.pods, { name: NEW_POD, allowed: null }] },
              note: s.deny
                ? 'The new pod starts closed. It must be opened on purpose, so a forgotten policy is noticed at once.'
                : 'No policy selects the new pod, so every pod in the cluster can connect to it. Nothing warns you.',
            }
      case 'allow':
        return !added || added.allowed
          ? null
          : {
              state: {
                ...s,
                pods: s.pods.map((p) => (p === added ? { ...p, allowed: 'nginx' } : p)),
              },
              note: 'The policy selects superset and allows one source, nginx. All other sources stay out.',
            }
    }
  },
  next: () => ({ type: 'deploy' }),
}

// ---------- 4. What policyTypes is when you leave it out ----------

export interface TypeSettings {
  egressRules: boolean
  policyTypes: boolean
}
/** Ingress is always assumed; Egress only when the policy has egress rules. */
export function types({ egressRules, policyTypes }: TypeSettings) {
  return { ingress: !policyTypes, egress: policyTypes || egressRules }
}
