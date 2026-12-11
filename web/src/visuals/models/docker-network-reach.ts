// Who can reach Postgres, given its network and its published port. Rules checked against
// Docker Engine 29 on Linux: no DNS on the default bridge, no published ports for a container
// that is only on an internal network, and published ports that bypass ufw's rules.
export type Net = 'default' | 'user' | 'internal'
export type Publish = 'none' | 'all' | 'loopback'

export interface Settings {
  net: Net
  publish: Publish
}

export type CallerId = 'api' | 'other' | 'host' | 'lan' | 'egress'

export interface Attempt {
  caller: CallerId
  label: string
  target: string
  ok: boolean
  why: string
  line: number
}

export function code(s: Settings): string[] {
  const net = s.net === 'default' ? '    network_mode: bridge' : '    networks: [backend]'
  const ports =
    s.publish === 'none'
      ? '    # no ports: only containers on its network'
      : s.publish === 'all'
        ? '    ports: ["5432:5432"]'
        : '    ports: ["127.0.0.1:5432:5432"]'
  const lines = [
    'services:',
    '  postgres:',
    '    image: postgres:18.7',
    '    environment: {POSTGRES_PASSWORD_FILE: /run/secrets/pg}',
    net,
    ports,
    '  api:',
    net,
  ]
  if (s.net !== 'default')
    lines.push('networks:', '  backend:', s.net === 'internal' ? '    internal: true' : '    {}')
  return lines
}

export function reach(s: Settings): Attempt[] {
  const lines = code(s)
  const at = (needle: string) =>
    Math.max(
      0,
      lines.findIndex((l) => l.includes(needle)),
    )
  const netLine = at(s.net === 'default' ? 'network_mode' : 'networks: [backend]')
  const portLine = at(s.publish === 'none' ? 'no ports' : 'ports:')
  const internalLine = s.net === 'internal' ? at('internal: true') : netLine
  const published = s.publish !== 'none' && s.net !== 'internal'

  const api: Attempt =
    s.net === 'default'
      ? {
          caller: 'api',
          label: 'api, same network',
          target: 'postgres:5432',
          ok: false,
          why: 'The default bridge has no DNS for names',
          line: netLine,
        }
      : {
          caller: 'api',
          label: 'api, same network',
          target: 'postgres:5432',
          ok: true,
          why: "Docker's DNS on the network finds postgres",
          line: netLine,
        }

  const other: Attempt = {
    caller: 'other',
    label: 'a container on another network',
    target: 'postgres:5432',
    ok: false,
    why: 'Not on its network: the name does not exist there',
    line: netLine,
  }

  const host: Attempt = !published
    ? {
        caller: 'host',
        label: 'the host itself',
        target: '127.0.0.1:5432',
        ok: false,
        why:
          s.net === 'internal' && s.publish !== 'none'
            ? 'Internal-only containers get no published ports: refused'
            : 'No port is published: refused',
        line: s.net === 'internal' && s.publish !== 'none' ? internalLine : portLine,
      }
    : {
        caller: 'host',
        label: 'the host itself',
        target: '127.0.0.1:5432',
        ok: true,
        why: 'The published port forwards to the container',
        line: portLine,
      }

  const lan: Attempt =
    published && s.publish === 'all'
      ? {
          caller: 'lan',
          label: 'another machine',
          target: 'vm:5432',
          ok: true,
          why: 'Published on every interface, and Docker’s rules bypass ufw',
          line: portLine,
        }
      : {
          caller: 'lan',
          label: 'another machine',
          target: 'vm:5432',
          ok: false,
          why:
            s.publish === 'loopback' && s.net !== 'internal'
              ? 'Bound to 127.0.0.1 only: refused from outside'
              : s.net === 'internal' && s.publish !== 'none'
                ? 'Internal-only containers get no published ports: refused'
                : 'No port is published: refused',
          line: s.net === 'internal' && s.publish !== 'none' ? internalLine : portLine,
        }

  const egress: Attempt =
    s.net === 'internal'
      ? {
          caller: 'egress',
          label: 'postgres calling out',
          target: 'pypi.org:443',
          ok: false,
          why: 'An internal network has no route out',
          line: internalLine,
        }
      : {
          caller: 'egress',
          label: 'postgres calling out',
          target: 'pypi.org:443',
          ok: true,
          why: 'Bridge networks NAT out through the host',
          line: netLine,
        }

  return [api, other, host, lan, egress]
}
