// Namespace `data` runs airflow-worker, a notebook and postgres. Four connections are tried:
// two into postgres on 5432 (by Service name), one DNS lookup, one call to a partner API
// outside the cluster. Policies: deny all ingress, allow airflow → postgres, and an egress mode.
// Kubernetes docs: any policy that selects a pod for ingress isolates it, so the allow rule alone
// already closes postgres to everyone else.
// https://kubernetes.io/docs/concepts/services-networking/network-policies/
export type Egress = 'open' | 'deny-all' | 'cluster-dns'

export interface Policies {
  enforced: boolean
  denyIngress: boolean
  allowAirflowPg: boolean
  egress: Egress
}

export interface Connection {
  name: string
  allowed: boolean
  reason: string
}

/** True when some ingress policy selects postgres. */
function postgresIsolated(p: Policies): boolean {
  return p.denyIngress || p.allowAirflowPg
}

export function connections(p: Policies): Connection[] {
  if (!p.enforced)
    return [
      'airflow-worker → postgres:5432',
      'notebook → postgres:5432',
      'airflow-worker → kube-dns:53',
      'airflow-worker → partner API',
    ].map((name) => ({ name, allowed: true, reason: 'the CNI ignores policies' }))

  const dnsOk = p.egress !== 'deny-all'
  const pgIngress = (from: 'airflow' | 'notebook'): string | null => {
    if (!postgresIsolated(p)) return null
    if (from === 'airflow' && p.allowAirflowPg) return null
    return 'ingress to postgres not allowed'
  }
  const toPg = (from: 'airflow' | 'notebook'): Connection => {
    const name = `${from === 'airflow' ? 'airflow-worker' : 'notebook'} → postgres:5432`
    if (!dnsOk) return { name, allowed: false, reason: 'name lookup blocked (no DNS egress)' }
    const blocked = pgIngress(from)
    return blocked
      ? { name, allowed: false, reason: blocked }
      : { name, allowed: true, reason: 'allowed' }
  }
  return [
    toPg('airflow'),
    toPg('notebook'),
    {
      name: 'airflow-worker → kube-dns:53',
      allowed: dnsOk,
      reason: dnsOk ? 'allowed' : 'egress denied, DNS included',
    },
    {
      name: 'airflow-worker → partner API',
      allowed: p.egress === 'open',
      reason: p.egress === 'open' ? 'allowed' : 'egress outside the cluster denied',
    },
  ]
}

export function postgresOpenTo(p: Policies): string {
  if (!p.enforced || !postgresIsolated(p)) return 'every pod'
  return p.allowAirflowPg ? 'airflow only' : 'nobody'
}

export function note(p: Policies): string {
  if (!p.enforced)
    return 'The network plugin does not enforce NetworkPolicy (Flannel alone, for example): the policies exist but nothing is blocked.'
  if (p.egress === 'deny-all')
    return 'Denying all egress also blocks DNS on port 53, so connections by Service name fail before they start.'
  if (p.denyIngress && !p.allowAirflowPg)
    return 'Deny-all ingress selects every pod in the namespace. Postgres now accepts nothing until a policy allows it.'
  if (p.denyIngress)
    return 'Policies add up: deny-all plus one allow rule lets only airflow-worker reach postgres on 5432.'
  if (p.allowAirflowPg)
    return 'The allow rule selects postgres, and that alone isolates it: only airflow-worker gets in. Other pods still accept all ingress.'
  if (p.egress === 'cluster-dns')
    return 'No ingress policy, so postgres accepts every pod. The egress policy lets pods reach the cluster and DNS, but nothing outside.'
  return 'No policy selects these pods, so every connection is allowed.'
}
