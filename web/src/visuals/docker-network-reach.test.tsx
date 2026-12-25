import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DockerNetworkReach, {
  DockerDnsRecreate,
  DockerNetworkMembership,
  DockerPortsLine,
  DockerProbeOrder,
} from './docker-network-reach'
import {
  CALLERS,
  code,
  connects,
  networkMachine,
  published,
  route,
  type Settings,
} from './models/docker-network-reach'
import {
  DNS,
  membership,
  PORT_FORMS,
  PROBES,
  probeMachine,
  type DnsEvent,
} from './models/docker-network-views'

const ALL: Settings[] = (['default', 'user', 'internal'] as const).flatMap((net) =>
  (['none', 'all', 'loopback'] as const).flatMap((publish) =>
    [true, false].map((ufw) => ({ net, publish, ufw })),
  ),
)

const DNS_EVENTS: DnsEvent[] = [{ type: 'recreate' }, { type: 'name' }, { type: 'saved' }]

describe('docker-network-reach model', () => {
  test('only the last hop has a result, for every setting', () => {
    for (const s of ALL)
      for (const c of CALLERS) {
        const hops = route(s, c)
        expect(hops.map((h) => h.result !== undefined)).toEqual(
          hops.map((_, i) => i === hops.length - 1),
        )
      }
  })

  test('who gets through', () => {
    for (const s of ALL) {
      expect(connects(s, 'api')).toBe(s.net !== 'default')
      expect(connects(s, 'report')).toBe(false)
      expect(connects(s, 'vm')).toBe(published(s))
      // ufw never decides whether the laptop gets in; it only changes how it is turned away.
      expect(connects(s, 'laptop')).toBe(s.publish === 'all' && s.net !== 'internal')
      expect(connects(s, 'postgres')).toBe(s.net !== 'internal')
    }
  })

  test('a packet that comes in through a published port never meets ufw', () => {
    for (const s of ALL)
      for (const c of CALLERS)
        if (connects(s, c)) expect(route(s, c).map((h) => h.spot)).not.toContain('ufw')
  })

  test('Forward ends with all five tried and one prediction, for every setting', () => {
    for (const settings of ALL) {
      const m = networkMachine(settings)
      const end = toEnd(m, m.initial, { type: 'predict', value: null })
      expect(end.s.tried).toHaveLength(5)
      expect(end.question?.revealed).toBe(true)
      expect(end.question?.options).toContain(end.question?.answer)
    }
  })

  test('pressing the same caller twice at the start does nothing', () => {
    const m = networkMachine({ net: 'user', publish: 'all', ufw: true })
    const sent = m.step(m.initial, { type: 'send', caller: 'api' })?.state ?? m.initial
    expect(m.step(sent, { type: 'send', caller: 'api' })).toBeNull()
  })

  test('the compose file fits the panel', () => {
    for (const s of ALL) for (const l of code(s)) expect(l.length, l).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('DNS always has the address redis has now', () => {
    for (const s of reachable(DNS, DNS_EVENTS)) expect([null, s.ip]).toContain(s.looked)
  })

  test('the address changes only because another container took the free one', () => {
    // Docker gives out the first free address, so a recreate alone often keeps it.
    const moved = DNS.step(DNS.initial, { type: 'recreate' })
    expect(moved?.note).toContain('another container has taken 172.20.0.2')
    expect(DNS.step(moved?.state ?? DNS.initial, { type: 'saved' })?.note).toContain(
      'belongs to another container',
    )
  })

  test('cloudflared does not see postgres', () => {
    expect(membership('cloudflared')).toEqual({ nets: ['edge'], peers: ['caddy'], out: true })
    expect(membership('postgres').out).toBe(false)
    expect(membership('caddy').peers).toEqual(['postgres', 'api', 'keycloak', 'cloudflared'])
  })

  test('a probe series stops at the first no', () => {
    for (const trouble of ['network', 'password'] as const) {
      const probes = PROBES[trouble]
      expect(probes.map((p) => p.ok)).toEqual(probes.map((_, i) => i < probes.length - 1))
      const m = probeMachine(trouble)
      expect(toEnd(m, m.initial).done).toBe(probes.length)
    }
  })

  test('code fits the panel', () => {
    for (const l of [
      ...Object.values(PORT_FORMS).flatMap((f) => [f.yaml, f.ps]),
      ...Object.values(PROBES).flatMap((ps) => ps.flatMap((p) => p.command)),
    ])
      expect(l.length, l).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('docker-network-reach visuals', () => {
  test('ufw does not stop a published port, but an address in front does', async () => {
    const { container } = render(<DockerNetworkReach />)
    press('Laptop')
    pick('ufw drops it')
    press('Lock in', 'Forward')
    expect(place("1. Docker's address rules").getByText('172.20.0.2:5432')).toBeInTheDocument()
    press('Forward', 'Forward')
    expect(place('Laptop, 192.168.1.50').getByText('connected')).toBeInTheDocument()
    expect(screen.getByText(/Result: postgres answers/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])

    pick('127.0.0.1:5432:5432')
    press('Laptop', 'Skip', 'Forward', 'Forward')
    expect(place('2. ufw, for the VM itself').getByText('ends here')).toBeInTheDocument()
    expect(place('Laptop, 192.168.1.50').getByText('no answer, then a timeout')).toBeInTheDocument()
  })

  test('docker-proxy listens where the port is published', () => {
    render(<DockerNetworkReach />)
    expect(place('docker-proxy').getByText('listens on 0.0.0.0:5432')).toBeInTheDocument()
    pick('127.0.0.1:5432:5432')
    expect(place('docker-proxy').getByText('listens on 127.0.0.1:5432')).toBeInTheDocument()
  })

  test('the default bridge has no names, an internal network no way out', () => {
    render(<DockerNetworkReach />)
    pick('Default bridge')
    press('api', 'Forward')
    expect(
      place('api, on the same network').getByText('unknown host "postgres"'),
    ).toBeInTheDocument()
    pick('Internal network')
    press('pypi.org', 'Forward')
    expect(
      place('postgres, 172.20.0.2').getByText('could not resolve pypi.org'),
    ).toBeInTheDocument()
  })

  test('docker-dns-recreate: the saved address goes stale', async () => {
    const { container } = render(<DockerDnsRecreate />)
    press('Recreate redis', 'Connect by name', 'Connect by saved address')
    expect(place('worker').getByText('connected')).toBeInTheDocument()
    expect(place('worker').getByText('no redis there')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-ports-line: 127.0.0.1 closes the way from other machines', async () => {
    const { container } = render(<DockerPortsLine />)
    expect(screen.getAllByText('open')).toHaveLength(2)
    pick('With an address')
    expect(screen.getAllByText('open')).toHaveLength(1)
    pick('expose')
    expect(screen.queryByText('open')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-network-membership: from cloudflared only Caddy is in reach', async () => {
    const { container } = render(<DockerNetworkMembership />)
    expect(place('It can connect to').getByText('no route')).toBeInTheDocument()
    pick('cloudflared')
    expect(screen.getAllByText('by name')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-probe-order: a failed lookup ends the series', async () => {
    const { container } = render(<DockerProbeOrder />)
    press('Look up the name', 'Try the port', 'Ask the service')
    expect(screen.getByText('-NOAUTH Authentication required.')).toBeInTheDocument()
    pick('Report B')
    press('Look up the name')
    expect(button('Try the port')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })
})
