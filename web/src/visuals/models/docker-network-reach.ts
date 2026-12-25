// The path of a connection to Postgres, hop by hop. Facts:
// - Names: only user-defined networks have Docker's DNS at 127.0.0.11; the default bridge copies
//   the DNS servers of the host. https://docs.docker.com/engine/network/#dns-services
// - Published ports: a DNAT rule in the nat table rewrites the target before the kernel decides
//   where the packet goes, so the INPUT chain, where ufw has its rules, never sees it.
//   https://docs.docker.com/engine/network/packet-filtering-firewalls/#docker-and-ufw
// - Connections to 127.0.0.1 are taken by docker-proxy (userland-proxy, on by default):
//   https://github.com/moby/moby/blob/master/daemon/libnetwork/drivers/bridge/port_mapping_linux.go
// - Going out, the source address becomes that of the host (masquerade); an internal network has
//   no default route: https://docs.docker.com/reference/cli/docker/network/create/#internal
//   and forwardExtDNS in https://github.com/moby/moby/blob/master/daemon/libnetwork/resolver.go
//
// Simplified on purpose: IPv4, iptables, one packet stands for the whole connection, and the
// checks in the FORWARD chain are not drawn. All addresses are example values.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type Net = 'default' | 'user' | 'internal'
export type Publish = 'none' | 'all' | 'loopback'
export interface Settings {
  net: Net
  publish: Publish
  ufw: boolean
}

export const CALLERS = ['api', 'laptop', 'vm', 'report', 'postgres'] as const
export type Caller = (typeof CALLERS)[number]
export type Spot = 'caller' | 'dns' | 'nat' | 'proxy' | 'ufw' | 'bridge' | 'postgres' | 'pypi'

export const VM = '192.168.1.10'
const LAPTOP = '192.168.1.50'
const PYPI = '203.0.113.80'

export interface Hop {
  spot: Spot
  from: string
  to: string
  note: string
  /** Set on the last hop: what the caller sees. */
  result?: { ok: boolean; sees: string }
}

/** Only a container with a normal network gets its ports published. */
export const published = (s: Settings) => s.publish !== 'none' && s.net !== 'internal'

export function addresses({ net }: Settings) {
  const prefix = net === 'default' ? '172.17' : '172.20'
  return {
    subnet: `${prefix}.0.0/16`,
    bridge: `${prefix}.0.1`,
    bridgeName: net === 'default' ? 'docker0' : 'of network backend',
    postgres: `${prefix}.0.2`,
    api: `${prefix}.0.3`,
  }
}

export function code(s: Settings): string[] {
  const net = s.net === 'default' ? '    network_mode: bridge' : '    networks: [backend]'
  return [
    'services:',
    '  postgres:',
    '    image: postgres:18.7',
    net,
    s.publish === 'none'
      ? '    # no ports'
      : s.publish === 'all'
        ? '    ports: ["5432:5432"]'
        : '    ports: ["127.0.0.1:5432:5432"]',
    '  api:',
    net,
    ...(s.net === 'default' ? [] : ['networks:']),
    ...(s.net === 'user' ? ['  backend: {}'] : []),
    ...(s.net === 'internal' ? ['  backend:', '    internal: true'] : []),
  ]
}
export const NET_LINE = 3
export const PORT_LINE = 4
export const INTERNAL_LINE = 9

export function dnsNames(s: Settings, caller: Caller | null): readonly string[] {
  if (s.net === 'default' && caller !== 'report') return []
  const a = addresses(s)
  return caller === 'report'
    ? ['report → 172.21.0.2']
    : [`postgres → ${a.postgres}`, `api → ${a.api}`]
}

const answered = { ok: true, sees: 'connected' }

/** Every hop after the caller. The last one has the result. */
export function route(s: Settings, caller: Caller): Hop[] {
  const a = addresses(s)
  const target = `${a.postgres}:5432`
  const arrive = (from: string, note = ''): Hop[] => [
    {
      spot: 'bridge',
      from,
      to: target,
      note: `${note}The bridge ${a.bridgeName} is a switch inside the kernel. It hands the packet to the container that has ${a.postgres}.`,
    },
    {
      spot: 'postgres',
      from,
      to: target,
      note: 'Postgres listens on 5432 and answers. The answer goes back the same way, and any address that was changed is changed back.',
      result: answered,
    },
  ]

  switch (caller) {
    case 'api': {
      const ask = { spot: 'dns', from: a.api, to: 'postgres:5432' } as const
      if (s.net === 'default')
        return [
          {
            ...ask,
            note: 'On the default bridge, api got the DNS servers of the host. They know nothing about containers, so the name does not exist. The IP address would work, until postgres is recreated.',
            result: { ok: false, sees: 'unknown host "postgres"' },
          },
        ]
      return [
        {
          ...ask,
          to: target,
          note: `Docker's DNS keeps the names of this network. It answers ${a.postgres}, and api now has an address to connect to.`,
        },
        ...arrive(
          a.api,
          'Both containers are on this network: no published port and no address change is needed. ',
        ),
      ]
    }
    case 'report':
      return [
        {
          spot: 'dns',
          from: '172.21.0.2',
          to: 'postgres:5432',
          note: "report asks the same address, 127.0.0.11, but Docker's DNS answers only with names from the asker's own networks. postgres is not on network reports.",
          result: { ok: false, sees: 'unknown host "postgres"' },
        },
      ]
    case 'vm':
      return published(s)
        ? [
            {
              spot: 'proxy',
              from: '127.0.0.1',
              to: '127.0.0.1:5432',
              note: 'The published port has a small process, docker-proxy, that accepts connections to 127.0.0.1:5432. It opens a second connection to the container.',
            },
            ...arrive(a.bridge),
          ]
        : [
            {
              spot: 'ufw',
              from: '127.0.0.1',
              to: '127.0.0.1:5432',
              note: `${s.publish === 'none' ? 'No port is published' : 'All networks of postgres are internal, so Docker does not publish its port'}. ${s.ufw ? 'ufw lets local traffic pass, but nothing' : 'Nothing'} on the VM listens on 5432. From the VM, only the container address ${a.postgres} would work.`,
              result: { ok: false, sees: 'connection refused, at once' },
            },
          ]
    case 'laptop': {
      const to = `${VM}:5432`
      if (published(s) && s.publish === 'all')
        return [
          {
            spot: 'nat',
            from: LAPTOP,
            to: target,
            note: `Docker's rule for the published port matches and changes the target to ${target}. The packet is no longer for the VM itself, so the kernel forwards it. ${s.ufw ? 'ufw guards what is for the VM itself, and never sees this packet.' : ''}`.trim(),
          },
          ...arrive(LAPTOP),
        ]
      return [
        {
          spot: 'nat',
          from: LAPTOP,
          to,
          note: published(s)
            ? `The rule matches only 127.0.0.1, and this packet is for ${VM}. Nothing is changed: the packet is for the VM itself.`
            : 'There is no rule for port 5432. Nothing is changed: the packet is for the VM itself.',
        },
        {
          spot: 'ufw',
          from: LAPTOP,
          to,
          note: s.ufw
            ? 'A packet for the VM itself does pass the rules of ufw. Port 5432 is not allowed, so the packet is dropped without an answer.'
            : `ufw is off, so the packet reaches the VM. Nothing listens on ${VM}:5432, and the VM says so.`,
          result: {
            ok: false,
            sees: s.ufw ? 'no answer, then a timeout' : 'connection refused, at once',
          },
        },
      ]
    }
    case 'postgres': {
      const ask = { spot: 'dns', from: a.postgres, to: 'pypi.org:443' } as const
      if (s.net === 'internal')
        return [
          {
            ...ask,
            note: "pypi.org is not a container, so Docker's DNS has to ask a server outside. An internal network has no route out, so the name stays unknown. An IP address would not help: there is no way to it.",
            result: { ok: false, sees: 'could not resolve pypi.org' },
          },
        ]
      const to = `${PYPI}:443`
      return [
        {
          ...ask,
          to,
          note:
            s.net === 'default'
              ? `The DNS servers of the host know public names. They answer ${PYPI}.`
              : `pypi.org is not a container, so Docker's DNS asks the servers of the host and passes on the answer, ${PYPI}.`,
        },
        {
          spot: 'bridge',
          from: a.postgres,
          to,
          note: `The address is outside ${a.subnet}, so the packet goes to the default route: the bridge, ${a.bridge}.`,
        },
        {
          spot: 'nat',
          from: VM,
          to,
          note: `On the way out the kernel replaces the private source address with ${VM}. It remembers the connection, so the answer finds its way back.`,
        },
        {
          spot: 'pypi',
          from: VM,
          to,
          note: `pypi.org answers to ${VM}. It never learns that a container asked. Nothing was published: publishing is only for connections that come in.`,
          result: answered,
        },
      ]
    }
  }
}

export interface State {
  caller: Caller | null
  /** Hops done; 0 means the packet is still at the caller. */
  at: number
  tried: readonly Caller[]
}
export type Event = { type: 'send'; caller: Caller } | { type: 'hop' }

/** What each caller connects to. */
export const GOAL: Record<Caller, { name: string; from: string; to: string }> = {
  api: { name: 'api, on the same network', from: 'api', to: 'postgres:5432' },
  laptop: { name: `Laptop, ${LAPTOP}`, from: LAPTOP, to: `${VM}:5432` },
  vm: { name: 'psql on the VM itself', from: '127.0.0.1', to: '127.0.0.1:5432' },
  report: { name: 'report, on network reports', from: '172.21.0.2', to: 'postgres:5432' },
  postgres: { name: 'pypi.org', from: 'postgres', to: 'pypi.org:443' },
}

export const lastHop = (settings: Settings, s: State): Hop | null =>
  s.caller && s.at > 0 ? (route(settings, s.caller)[s.at - 1] ?? null) : null
export const connects = (settings: Settings, caller: Caller) =>
  route(settings, caller).at(-1)?.result?.ok === true

export const REACHES = 'postgres answers'
export const DROPPED = 'ufw drops it'
export const REFUSED = 'The VM refuses it'

export function networkMachine(settings: Settings): Machine<Asked<State>, Event | PredictEvent> {
  const flying = (s: State) => s.caller !== null && !lastHop(settings, s)?.result
  const machine: Machine<State, Event> = {
    initial: { caller: null, at: 0, tried: [] },
    intro:
      'Five connections, one at a time. Press Forward and watch two things: where the packet is, and which addresses it carries.',
    step(s, e): Outcome<State> | null {
      if (e.type === 'send') {
        if (s.caller === e.caller && s.at === 0) return null
        const goal = GOAL[e.caller]
        return {
          state: {
            caller: e.caller,
            at: 0,
            tried: [...s.tried.filter((c) => c !== e.caller), e.caller],
          },
          note:
            e.caller === 'postgres'
              ? 'Now the other direction: a script in the postgres container calls pypi.org.'
              : `${goal.name.split(',')[0]} connects to ${goal.to}.`,
        }
      }
      if (!s.caller || !flying(s)) return null
      const hop = route(settings, s.caller)[s.at]
      if (!hop) return null
      return {
        state: { ...s, at: s.at + 1 },
        note: `${hop.note}${hop.result && !hop.result.ok ? ` The caller sees: ${hop.result.sees}.` : ''}`,
      }
    },
    next(s) {
      if (flying(s)) return { type: 'hop' }
      const caller = CALLERS.find((c) => !s.tried.includes(c))
      return caller ? { type: 'send', caller } : null
    },
  }
  return predictOnce(machine, {
    place: 'network',
    ask(s) {
      if (s.caller !== 'laptop' || !flying(s)) return null
      return {
        text: `ufw ${settings.ufw ? 'allows only SSH' : 'is off'}. Another machine connects to port 5432 of the VM. What happens?`,
        options: [REACHES, DROPPED, REFUSED],
        answer: connects(settings, 'laptop') ? REACHES : settings.ufw ? DROPPED : REFUSED,
        why: 'The published port decides first. Only a packet that is still for the VM itself comes to ufw.',
      }
    },
    decides: (e, s) => e.type === 'hop' && route(settings, 'laptop').length === s.at + 1,
  })
}
