// Traffic into and inside a cluster. Facts (Kubernetes 1.37 documentation):
// https://kubernetes.io/docs/concepts/services-networking/gateway/
// https://gateway-api.sigs.k8s.io/reference/spec/ (404 without a matching route, 503 without
// endpoints, allowedRoutes: Same by default)
// https://kubernetes.io/docs/concepts/services-networking/ingress/#path-types
// https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/ (search, ndots)
// https://kubernetes.io/docs/reference/networking/virtual-ips/ (rules on each node)
// Names, addresses and ports are example values.
import type { Machine } from '../kit/sim'

// ---------- Gateway ----------

export type From = 'Same' | 'All'
export interface GatewayRequest {
  host: 'shop.example.com' | 'old.example.com'
  path: '/orders/17' | '/ordersheet' | '/cart'
}
export interface GatewaySetup {
  from: From
  ready: boolean
}
export interface Stop {
  text: string
  state: 'passed' | 'failed' | 'not reached'
}

/** Prefix compares whole path elements, not letters. */
export const prefixMatch = (prefix: string, path: string) => {
  const want = prefix.split('/').filter(Boolean)
  const have = path.split('/').filter(Boolean)
  return want.every((part, i) => have[i] === part)
}

const STOPS = [
  'HTTPRoute orders is attached',
  'The host matches the route',
  'The path matches the rule',
  'The Service has a ready pod',
]
export function route(setup: GatewaySetup, r: GatewayRequest) {
  const ok = [
    setup.from === 'All',
    r.host === 'shop.example.com',
    prefixMatch('/orders', r.path),
    setup.ready,
  ]
  const at = ok.indexOf(false)
  const stops: Stop[] = STOPS.map((text, i) => ({
    text,
    state: at === -1 || i < at ? 'passed' : i === at ? 'failed' : 'not reached',
  }))
  const notes = [
    'The Gateway is in infra and the route in sales. With from: Same, the Gateway does not accept the route, so it knows no path at all.',
    'No attached route has this host name, so the Gateway has nowhere to send the request.',
    r.path === '/ordersheet'
      ? '/ordersheet starts with the same letters, but a prefix is compared by whole parts between slashes: ordersheet is not orders.'
      : 'The route has a rule only for /orders and what is below it.',
    'The route is right, but no pod behind the Service is ready. This is a problem of the app or of the selector, not of the Gateway.',
  ]
  return {
    stops,
    status: at === -1 ? '200 OK' : at === 3 ? '503 Service Unavailable' : '404 Not Found',
    note: notes[at] ?? 'All four match, and a pod of orders-api answers.',
  }
}

export type PathRule = 'Exact' | 'Prefix'
export const PATHS = ['/orders', '/orders/', '/orders/17', '/ordersheet'] as const
export const pathMatch = (rule: PathRule, path: string) =>
  rule === 'Exact' ? path === '/orders' : prefixMatch('/orders', path)

// ---------- Service ports ----------

export type Caller = 'inside' | 'node' | 'outside'
export const CALLERS: Record<Caller, { url: string; types: readonly string[]; note: string }> = {
  inside: {
    url: 'http://web:80',
    types: ['ClusterIP', 'NodePort', 'LoadBalancer'],
    note: 'Every type has a ClusterIP, so pods inside the cluster can always use the name and port 80.',
  },
  node: {
    url: 'http://10.0.0.12:30080',
    types: ['NodePort', 'LoadBalancer'],
    note: 'NodePort opens port 30080 on every node. A LoadBalancer Service normally gets a node port too.',
  },
  outside: {
    url: 'http://203.0.113.9:80',
    types: ['LoadBalancer'],
    note: 'Only a LoadBalancer Service gets an address of its own outside, and only if something provides it.',
  },
}

// ---------- Service rewrite ----------

export interface RewriteState {
  ready: readonly string[]
  sent: string | null
  count: number
}
export type RewriteEvent = { type: 'send' } | { type: 'fail' }
export const REWRITE: Machine<RewriteState, RewriteEvent> = {
  initial: { ready: ['10.244.1.5', '10.244.2.8'], sent: null, count: 0 },
  intro: 'The rules on this node know the ready pods of Service cart, 10.96.7.7. Send a request.',
  step(s, e) {
    if (e.type === 'fail')
      return s.ready.length === 2
        ? {
            state: { ...s, ready: s.ready.slice(1), sent: null },
            note: '10.244.1.5 is no longer ready. kube-proxy took it out of the rules on every node.',
          }
        : null
    // The kernel picks at random; the model takes turns so that both targets are seen.
    const sent = s.ready[s.count % s.ready.length] ?? null
    return {
      state: { ...s, sent, count: s.count + 1 },
      note: `The kernel of this node replaced 10.96.7.7 with ${sent}. No other machine saw the Service address.`,
    }
  },
  next: () => ({ type: 'send' }),
}

// ---------- Search suffixes ----------

const SUFFIXES = ['shop.svc.cluster.local', 'svc.cluster.local', 'cluster.local']
export const NAMES = ['cart', 'mail.office', 'example.org', 'example.org.'] as const
export type LookupName = (typeof NAMES)[number]
const KNOWN: Record<string, string> = {
  'cart.shop.svc.cluster.local': '10.96.7.7',
  'mail.office.svc.cluster.local': '10.96.3.3',
  'example.org': 'an outside address',
}
/** The names a pod in namespace shop tries, up to the first answer. */
export function lookups(name: LookupName): { name: string; answer: string | null }[] {
  const absolute = name.endsWith('.')
  const plain = name.replace(/\.$/, '')
  const all = absolute ? [plain] : [...SUFFIXES.map((s) => `${plain}.${s}`), plain]
  const tried: { name: string; answer: string | null }[] = []
  for (const n of all) {
    const answer = KNOWN[n] ?? null
    tried.push({ name: n, answer })
    if (answer) break
  }
  return tried
}

// ---------- Find the broken layer ----------

export type Fault = 'dns' | 'selector' | 'port' | 'proxy' | 'policy'
export const FAULTS: readonly Fault[] = ['dns', 'selector', 'port', 'proxy', 'policy']
export const FAULT_LABEL: Record<Fault, string> = {
  dns: 'CoreDNS',
  selector: 'Service selector',
  port: 'targetPort',
  proxy: 'kube-proxy on this node',
  policy: 'NetworkPolicy',
}
export type Test = 'name' | 'endpoints' | 'service' | 'pod'
export const TESTS: readonly Test[] = ['name', 'endpoints', 'service', 'pod']
export const TEST_LABEL: Record<Test, string> = {
  name: 'Look up the name',
  endpoints: 'List the endpoints',
  service: 'Call the ClusterIP',
  pod: 'Call a pod IP',
}
export const COMMAND: Record<Test, string> = {
  name: 'nslookup orders-api.sales',
  endpoints: 'kubectl get endpointslices',
  service: 'wget -T 3 http://10.96.14.7',
  pod: 'wget -T 3 http://10.244.2.9:8080',
}
const FINE: Record<Test, string> = {
  name: 'Address: 10.96.14.7',
  endpoints: '10.244.2.9:8080',
  service: '200 OK',
  pod: '200 OK',
}
const BROKEN: Record<Fault, Partial<Record<Test, string>>> = {
  dns: { name: 'connection timed out' },
  selector: { endpoints: '<none>', service: 'connection refused' },
  port: { endpoints: '10.244.2.9:80', service: 'connection refused' },
  // The DNS server is called through a Service address too.
  proxy: { name: 'connection timed out', service: 'timed out' },
  policy: { service: 'timed out', pod: 'timed out' },
}
export const result = (fault: Fault, test: Test) => BROKEN[fault][test] ?? FINE[test]
/** The faults that agree with every test run so far. */
export const possible = (fault: Fault, ran: readonly Test[]) =>
  FAULTS.filter((f) => ran.every((t) => result(f, t) === result(fault, t)))

const PROOF: Record<Fault, string> = {
  dns: 'Only the name fails, and the ClusterIP answers. The rules and the app work, so CoreDNS is next: its pods, its log, its endpoints.',
  selector:
    'The Service has no endpoints although a pod answers on its own address. Its selector does not match the labels.',
  port: 'The endpoint has port 80, but the pod answers on 8080. The Service sends traffic to a port where nothing listens.',
  proxy:
    'Pod addresses work and Service addresses do not, and the lookup fails because the DNS server also has a Service address. The rules on this node are missing.',
  policy:
    'Name and endpoints are right, but even the pod address times out. A timeout, not a refusal, means that the packets are dropped.',
}

export interface DebugState {
  ran: readonly Test[]
  last: Test | null
  solved: boolean
}
export type DebugEvent = { type: 'run'; test: Test } | { type: 'name'; fault: Fault }
export const debugMachine = (fault: Fault): Machine<DebugState, DebugEvent> => ({
  initial: { ran: [], last: null, solved: false },
  intro: 'http://orders-api.sales does not answer from a pod in bi. Run a test.',
  step(s, e) {
    if (s.solved) return null
    if (e.type === 'run') {
      const ran = s.ran.includes(e.test) ? s.ran : [...s.ran, e.test]
      const left = possible(fault, ran).length
      return {
        state: { ...s, ran, last: e.test },
        note:
          (result(fault, e.test) === FINE[e.test]
            ? 'This part works as it should. '
            : 'This is not what a healthy Service shows. ') +
          (left === 1
            ? 'Only one cause still fits all your results.'
            : `${left} causes still fit your results.`),
      }
    }
    const fits = possible(fault, s.ran)
    if (!fits.includes(e.fault))
      return {
        state: s,
        note: `${FAULT_LABEL[e.fault]} does not fit: one of your results would look different. Compare them again.`,
      }
    if (fits.length > 1)
      return {
        state: s,
        note: `${FAULT_LABEL[e.fault]} is possible, but so ${fits.length === 2 ? 'is 1 other cause' : `are ${fits.length - 1} other causes`}. Run another test before you change anything.`,
      }
    return { state: { ...s, solved: true }, note: PROOF[fault] }
  },
  next(s) {
    if (s.solved) return null
    if (possible(fault, s.ran).length === 1) return { type: 'name', fault }
    const test = TESTS.find((t) => !s.ran.includes(t))
    return test ? { type: 'run', test } : null
  },
})
export const DEBUG = {
  dns: debugMachine('dns'),
  selector: debugMachine('selector'),
  port: debugMachine('port'),
  proxy: debugMachine('proxy'),
  policy: debugMachine('policy'),
} satisfies Record<Fault, unknown>
