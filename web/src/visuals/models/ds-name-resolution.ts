// How one name resolves from three callers: a laptop, a pod in namespace `airflow` on the
// Kubernetes platform, and a container of the Compose edition. Names: `silo` (short),
// `silo.storage` (service.namespace) and the public host `data.example.org`.
export type Caller = 'laptop' | 'pod' | 'compose'
export type Target = 'short' | 'namespaced' | 'public'

export interface Lookup {
  text: string
  /** Line of the caller's code panel the step comes from. */
  line: number
  ok?: boolean
}

export interface Resolution {
  name: string
  steps: Lookup[]
  ok: boolean
  result: string
}

export const CODE: Record<Caller, { label: string; lines: readonly string[] }> = {
  laptop: {
    label: 'Public DNS and the Traefik route',
    lines: [
      '# public zone',
      'data.example.org.  A  203.0.113.10  ; the VM',
      '# Traefik on the VM',
      'match: Host(`data.example.org`) && PathPrefix(`/silo`)',
      '# nothing public is named silo or silo.storage',
    ],
  },
  pod: {
    label: '/etc/resolv.conf in an airflow pod, and CoreDNS',
    lines: [
      'nameserver 10.43.0.10',
      'search airflow.svc.cluster.local svc.cluster.local cluster.local',
      'options ndots:5',
      '# CoreDNS: the public name goes to Traefik inside',
      'rewrite name data.example.org traefik.ingress.svc.cluster.local',
      '# Service silo in namespace storage',
      'silo.storage.svc.cluster.local -> 10.43.18.7',
    ],
  },
  compose: {
    label: 'compose.yml and Docker’s DNS',
    lines: [
      'services:',
      '  silo:',
      '    image: ghcr.io/<org>/silo',
      '# every container asks Docker’s DNS',
      'nameserver 127.0.0.11',
      '# PLATFORM_URL=http://data.localhost',
      '# curl, browsers: *.localhost = 127.0.0.1, the caller',
    ],
  },
}

const NAMES: Record<Target, string> = {
  short: 'silo',
  namespaced: 'silo.storage',
  public: 'data.example.org',
}

export function resolve(caller: Caller, target: Target): Resolution {
  const name = caller === 'compose' && target === 'public' ? 'data.localhost' : NAMES[target]
  if (caller === 'laptop') {
    if (target === 'public')
      return {
        name,
        steps: [
          { text: 'Ask the public DNS for data.example.org', line: 1 },
          { text: 'A record: 203.0.113.10, the VM', line: 1, ok: true },
          { text: 'Traefik matches the host and /silo, forwards to Silo', line: 3, ok: true },
        ],
        ok: true,
        result: '203.0.113.10 via Traefik',
      }
    return {
      name,
      steps: [
        { text: `Ask the public DNS for ${name}`, line: 4 },
        { text: 'NXDOMAIN: internal names do not exist outside', line: 4, ok: false },
      ],
      ok: false,
      result: 'not found',
    }
  }
  if (caller === 'pod') {
    if (target === 'short')
      return {
        name,
        steps: [
          { text: 'Fewer than 5 dots: try the search list first', line: 2 },
          { text: 'silo.airflow.svc.cluster.local: no such Service', line: 1, ok: false },
          { text: 'silo.svc.cluster.local, silo.cluster.local: not found', line: 1, ok: false },
          { text: 'silo as written: not found. Silo is in namespace storage', line: 5, ok: false },
        ],
        ok: false,
        result: 'not found',
      }
    if (target === 'namespaced')
      return {
        name,
        steps: [
          { text: 'Fewer than 5 dots: try the search list first', line: 2 },
          { text: 'silo.storage.airflow.svc.cluster.local: not found', line: 1, ok: false },
          { text: 'silo.storage.svc.cluster.local: the Service', line: 6, ok: true },
        ],
        ok: true,
        result: '10.43.18.7 (ClusterIP)',
      }
    return {
      name,
      steps: [
        { text: 'Fewer than 5 dots: the search list comes first, all not found', line: 2 },
        { text: 'data.example.org as written reaches CoreDNS', line: 0 },
        { text: 'The rewrite answers with Traefik’s ClusterIP', line: 4, ok: true },
      ],
      ok: true,
      result: 'Traefik inside the cluster',
    }
  }
  if (target === 'short')
    return {
      name,
      steps: [
        { text: 'Ask Docker’s DNS for silo', line: 4 },
        { text: 'The service name silo is a DNS name on the project network', line: 1, ok: true },
      ],
      ok: true,
      result: 'the silo container’s IP',
    }
  if (target === 'namespaced')
    return {
      name,
      steps: [
        { text: 'Ask Docker’s DNS for silo.storage', line: 4 },
        { text: 'Compose has no namespaces: no such name', line: 1, ok: false },
      ],
      ok: false,
      result: 'not found',
    }
  return {
    name,
    steps: [
      { text: 'data.localhost is a *.localhost name', line: 5 },
      { text: 'curl sends it to 127.0.0.1: the calling container itself', line: 6, ok: false },
      {
        text: 'Nothing listens there: connection refused (other clients find no such name)',
        line: 6,
        ok: false,
      },
    ],
    ok: false,
    result: 'connection refused',
  }
}
