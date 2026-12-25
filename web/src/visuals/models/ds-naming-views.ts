// Small views for "Names, addresses and routing". Checked against
// https://kubernetes.io/docs/concepts/services-networking/service/ (stable name and virtual IP,
// EndpointSlices follow the pods), .../dns-pod-service/ and the resolv.conf(5) manual page (search
// list, ndots, trailing dot), https://docs.docker.com/compose/how-tos/networking/ (service names
// on the project's network), getent(1) (exit 2: not found),
// https://doc.traefik.io/traefik/middlewares/http/stripprefix/ and
// https://coredns.io/plugins/rewrite/. Addresses are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. The name and virtual IP stay, the pod IP does not ----------

export const VIRTUAL_IP = '10.43.18.7'
export const POD_IPS = ['10.42.0.12', '10.42.0.27', '10.42.0.35'] as const
export interface EndpointState {
  pod: 0 | 1 | 2
  /** The address the client once wrote down is still the pod's. */
  noted: boolean
  last: 'name' | 'ip' | null
}
export interface EndpointEvent {
  type: 'restart' | 'name' | 'ip'
}
export const ENDPOINTS: Machine<EndpointState, EndpointEvent> = {
  initial: { pod: 0, noted: true, last: null },
  intro: `Somebody wrote down the address of the Silo pod, ${POD_IPS[0]}. Replace the pod, then call it by name and by that address.`,
  step(s, e) {
    if (e.type === 'restart') {
      if (s.pod === 2) return null
      const pod = s.pod === 0 ? 1 : 2
      return {
        state: { pod, noted: false, last: null },
        note: `A new pod replaces the old one and gets ${POD_IPS[pod]}. The Service now points at it. Its name and virtual IP did not change.`,
      }
    }
    if (e.type === 'name')
      return {
        state: { ...s, last: 'name' },
        note: `silo.storage resolves to ${VIRTUAL_IP}, and the Service sends the call on to ${POD_IPS[s.pod]}. It works.`,
      }
    return {
      state: { ...s, last: 'ip' },
      note: s.noted
        ? `The call to ${POD_IPS[0]} works, for now: the pod still has this address.`
        : `The call to ${POD_IPS[0]} fails. Silo has moved to ${POD_IPS[s.pod]}. Later another pod may even get the old address.`,
    }
  },
  next: (s) => (s.pod === 2 ? null : { type: 'restart' }),
}

// ---------- 2. Which names the resolver really asks for ----------

const SEARCH = ['airflow.svc.cluster.local', 'svc.cluster.local', 'cluster.local'] as const
const NDOTS = 5
const EXISTS: readonly string[] = ['silo.storage.svc.cluster.local', 'api.example.com']
export const NAMES = {
  short: { label: 'service and namespace', name: 'silo.storage' },
  full: { label: 'full name', name: 'silo.storage.svc.cluster.local' },
  dot: { label: 'full name, with a dot', name: 'silo.storage.svc.cluster.local.' },
  outside: { label: 'outside name', name: 'api.example.com' },
} as const
export type NameCase = keyof typeof NAMES

/** The lookups up to the first answer. */
export function lookups(name: string): { asked: string; found: boolean }[] {
  const plain = name.replace(/\.$/, '')
  const searched = SEARCH.map((x) => `${plain}.${x}`)
  const order =
    name !== plain
      ? [plain]
      : plain.split('.').length - 1 < NDOTS
        ? [...searched, plain]
        : [plain, ...searched]
  const hit = order.findIndex((x) => EXISTS.includes(x))
  return order.slice(0, hit < 0 ? order.length : hit + 1).map((asked) => ({
    asked,
    found: EXISTS.includes(asked),
  }))
}

// ---------- 3. Who knows a Compose name ----------

export const ASKERS = {
  inside: {
    label: 'Same project',
    lines: ['$ docker compose exec metabase \\', '    getent hosts silo', '172.18.0.5   silo'],
    found: true,
    note: 'Containers of the project ask the DNS server of their network, and it knows every service name.',
  },
  other: {
    label: 'Another container',
    lines: ['$ docker run --rm debian \\', '    getent hosts silo', '# no output, exit code 2'],
    found: false,
    note: 'This container was started outside the project. It is not on the project network, so the name means nothing there.',
  },
  host: {
    label: 'The host itself',
    lines: ['$ getent hosts silo', '# no output, exit code 2'],
    found: false,
    note: 'The host asks its own DNS server. Service names exist only inside the project network.',
  },
} as const
export type Asker = keyof typeof ASKERS

// ---------- 4. What the app receives ----------

export const ROUTES = {
  strip: {
    label: 'Metabase, stripped',
    asked: '/metabase/api/health',
    middleware: 'removes /metabase',
    app: 'metabase:3000',
    gets: '/api/health',
    ok: true,
    note: 'Metabase serves its pages from /, so the route removes the prefix first.',
  },
  keep: {
    label: 'Airflow, kept',
    asked: '/airflow/api/v2/version',
    middleware: 'changes nothing',
    app: 'airflow-api-server:8080',
    gets: '/airflow/api/v2/version',
    ok: true,
    note: 'Airflow has a base URL setting and expects /airflow in every path, so the route keeps it.',
  },
  forgot: {
    label: 'Metabase, strip forgotten',
    asked: '/metabase/api/health',
    middleware: 'none',
    app: 'metabase:3000',
    gets: '/metabase/api/health',
    ok: false,
    note: 'Metabase has no API under /metabase, so the health answer never comes.',
  },
} as const
export type Route = keyof typeof ROUTES

// ---------- 5. One public name, two answers ----------

export const PUBLIC_IP = '203.0.113.10'
export const TRAEFIK_IP = '10.43.0.20'
export interface HairpinState {
  rewrite: boolean
  last: 'laptop' | 'pod' | null
}
export interface HairpinEvent {
  type: 'laptop' | 'pod' | 'rewrite'
}
export const HAIRPIN: Machine<HairpinState, HairpinEvent> = {
  initial: { rewrite: false, last: null },
  intro:
    'A laptop and a notebook pod open the same address: https://data.example.org/polaris. Let both call it, then add the DNS rewrite.',
  step(s, e) {
    if (e.type === 'rewrite')
      return {
        state: { rewrite: !s.rewrite, last: null },
        note: s.rewrite
          ? 'CoreDNS has no special rule any more: pods get the public address again.'
          : 'CoreDNS now answers this one name with the address of Traefik. Only pods ask CoreDNS, so nothing changes for the laptop.',
      }
    const state = { ...s, last: e.type }
    if (e.type === 'laptop')
      return {
        state,
        note: `The laptop asks public DNS and gets ${PUBLIC_IP}. The request comes in from outside and reaches Traefik.`,
      }
    return {
      state,
      note: s.rewrite
        ? `The pod gets ${TRAEFIK_IP} and stays inside the cluster. Same URL, same certificate, and it reaches Traefik.`
        : `The pod gets ${PUBLIC_IP}. Its request would have to leave and come back in through the same router. In this network that fails, and the call times out.`,
    }
  },
  next: () => ({ type: 'pod' }),
}
