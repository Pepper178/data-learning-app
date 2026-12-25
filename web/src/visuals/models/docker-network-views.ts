// Small views for "Networks and ports". Facts: see docker-network-reach.ts and
// https://docs.docker.com/engine/network/port-publishing/ (forms of a published port, the random
// host port), https://docs.docker.com/reference/compose-file/services/#expose, and
// https://redis.io/docs/latest/commands/auth/ (NOAUTH). A bridge gives out the first free
// address, so a recreated container often keeps its address and sometimes does not: getAddress in
// https://github.com/moby/moby/blob/master/daemon/libnetwork/ipams/defaultipam/allocator.go
// Addresses and names are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. A name follows its container ----------

export interface DnsState {
  /** The last number of the address of redis: 172.20.0.x. */
  ip: number
  /** What the worker got from DNS when it last connected by name. */
  looked: number | null
  /** Whether the worker tried the address in its settings file. */
  triedSaved: boolean
}
export type DnsEvent = { type: 'recreate' } | { type: 'name' } | { type: 'saved' }
export const SAVED_IP = 2
export const address = (n: number) => `172.20.0.${n}`

export const DNS: Machine<DnsState, DnsEvent> = {
  initial: { ip: SAVED_IP, looked: null, triedSaved: false },
  intro:
    'worker can connect by the name redis, or by the address that somebody wrote in its settings. Recreate redis and try both.',
  step(s, e) {
    switch (e.type) {
      case 'recreate': {
        const ip = s.ip === SAVED_IP ? 5 : s.ip + 1
        return s.ip > 6
          ? null
          : {
              state: { ip, looked: null, triedSaved: false },
              note: `Often a new container gets the same address again. Not this time: another container has taken ${address(s.ip)} in between, so redis gets ${address(ip)}. Docker's DNS has the new address at once.`,
            }
      }
      case 'name':
        return s.looked === s.ip
          ? null
          : {
              state: { ...s, looked: s.ip },
              note: `worker asks 127.0.0.11 for redis and gets ${address(s.ip)}, the address it has now.`,
            }
      case 'saved':
        return s.triedSaved
          ? null
          : {
              state: { ...s, triedSaved: true },
              note:
                s.ip === SAVED_IP
                  ? 'It works, but only because redis still has the address from the day somebody wrote it down.'
                  : `${address(SAVED_IP)} now belongs to another container, and that one is not redis.`,
            }
    }
  },
  next: () => ({ type: 'recreate' }),
}

// ---------- 2. The parts of a ports line ----------

export type PortForm = 'expose' | 'container' | 'both' | 'loopback'
export const PORT_FORMS: Record<
  PortForm,
  { yaml: string; ps: string; loopback: string | null; vm: string | null; note: string }
> = {
  expose: {
    yaml: 'expose: ["3000"]',
    ps: '3000/tcp',
    loopback: null,
    vm: null,
    note: 'Documentation only. Containers on the same network reach port 3000 with or without this line.',
  },
  container: {
    yaml: 'ports: ["3000"]',
    ps: '0.0.0.0:32768->3000/tcp',
    loopback: '127.0.0.1:32768',
    vm: '192.168.1.10:32768',
    note: 'One number is the container port. Docker picks a free host port, which may be another one after a recreate, and opens it on every address.',
  },
  both: {
    yaml: 'ports: ["8080:3000"]',
    ps: '0.0.0.0:8080->3000/tcp',
    loopback: '127.0.0.1:8080',
    vm: '192.168.1.10:8080',
    note: 'Host port first, container port second. With no address in front, it is open on every address of the VM.',
  },
  loopback: {
    yaml: 'ports: ["127.0.0.1:8080:3000"]',
    ps: '127.0.0.1:8080->3000/tcp',
    loopback: '127.0.0.1:8080',
    vm: null,
    note: 'The address in front says where the port is open. 127.0.0.1 can be used only by programs on the VM itself.',
  },
}

// ---------- 3. Which networks a service joins ----------

export const NETWORKS = {
  internal: { internal: true, members: ['postgres', 'api', 'keycloak', 'caddy'] },
  edge: { internal: false, members: ['caddy', 'cloudflared'] },
} as const
export type NetworkName = keyof typeof NETWORKS
export type Service = 'postgres' | 'caddy' | 'cloudflared'
const has = (members: readonly string[], service: string) => members.includes(service)

export function membership(service: Service) {
  const nets = (Object.keys(NETWORKS) as NetworkName[]).filter((n) =>
    has(NETWORKS[n].members, service),
  )
  return {
    nets,
    peers: nets.flatMap((n) => NETWORKS[n].members.filter((m) => m !== service)),
    /** One network that is not internal is enough for a default route. */
    out: nets.some((n) => !NETWORKS[n].internal),
  }
}

// ---------- 4. Name, port, answer ----------

export type Trouble = 'network' | 'password'
export interface ProbeState {
  done: number
}
export interface ProbeEvent {
  type: 'probe'
  n: number
}
export interface Probe {
  question: string
  command: readonly string[]
  output: string
  ok: boolean
  note: string
}
const NAME = { question: '1. Does the name resolve?', command: ['$ nslookup redis'] }
export const PROBES: Record<Trouble, readonly Probe[]> = {
  network: [
    {
      ...NAME,
      output: "** server can't find redis: NXDOMAIN",
      ok: false,
      note: 'Stop here. No running container called redis is on this network, so testing the port makes no sense yet. Compare the networks of both containers with docker inspect.',
    },
  ],
  password: [
    {
      ...NAME,
      output: 'Address: 172.20.0.2',
      ok: true,
      note: 'The name resolves, so both containers share a network and redis runs. Go on to the port.',
    },
    {
      question: '2. Is the port open?',
      command: ['$ nc -z -w 2 redis 6379 \\', '    && echo open || echo closed'],
      output: 'open',
      ok: true,
      note: 'Something listens on 6379. The network is fine: whatever is wrong is in the service or in its settings.',
    },
    {
      question: '3. Does the service answer?',
      command: ["$ printf 'PING\\r\\n' \\", '    | nc -w 2 redis 6379'],
      output: '-NOAUTH Authentication required.',
      ok: false,
      note: 'Redis itself answers, and names the problem: the worker has no password. No network change would have fixed this.',
    },
  ],
}

export const probeMachine = (trouble: Trouble): Machine<ProbeState, ProbeEvent> => ({
  initial: { done: 0 },
  intro: 'worker cannot use redis. You are in a throwaway container on the network of worker.',
  step(s, e) {
    const probe = PROBES[trouble][e.n]
    return probe && e.n === s.done ? { state: { done: s.done + 1 }, note: probe.note } : null
  },
  next: (s) => (PROBES[trouble][s.done] ? { type: 'probe', n: s.done } : null),
})
