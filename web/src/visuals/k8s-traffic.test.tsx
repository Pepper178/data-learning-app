import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import K8sAutoscaler, { K8sHpaFormula, K8sQuotaAdmission } from './k8s-autoscaler'
import K8sGatewayRouting, { K8sPathMatch, K8sServicePorts } from './k8s-gateway-routing'
import K8sNetworkDebug, { K8sDnsSearch, K8sServiceRewrite } from './k8s-network-debug'
import K8sVolumeLifecycle, { K8sClaimMatch, K8sAccessModes } from './k8s-volume-lifecycle'
import {
  AUTOSCALER,
  desired,
  MAX,
  MIN,
  pick,
  round,
  VOLUMES,
  type HpaState,
  type VolumeEvent,
} from './models/k8s-capacity'
import {
  COMMAND,
  DEBUG,
  FAULTS,
  lookups,
  PATHS,
  pathMatch,
  possible,
  route,
  TESTS,
  type DebugEvent,
} from './models/k8s-traffic'

const skip = { type: 'predict', value: null } as const

describe('routing', () => {
  test('the first check that fails decides the status', () => {
    const good = { host: 'shop.example.com', path: '/orders/17' } as const
    const open = { from: 'All', ready: true } as const
    expect(route(open, good).status).toBe('200 OK')
    expect(route({ ...open, from: 'Same' }, good).status).toBe('404 Not Found')
    expect(route(open, { ...good, host: 'old.example.com' }).status).toBe('404 Not Found')
    expect(route(open, { ...good, path: '/ordersheet' }).status).toBe('404 Not Found')
    expect(route({ ...open, ready: false }, good).status).toBe('503 Service Unavailable')
  })

  test('path types', () => {
    expect(PATHS.filter((p) => pathMatch('Exact', p))).toEqual(['/orders'])
    expect(PATHS.filter((p) => pathMatch('Prefix', p))).toEqual([
      '/orders',
      '/orders/',
      '/orders/17',
    ])
  })
})

describe('names and layers', () => {
  test('number of lookups', () => {
    expect(
      ['cart', 'mail.office', 'example.org', 'example.org.'].map(
        (n) => lookups(n as 'cart').length,
      ),
    ).toEqual([1, 2, 4, 1])
  })

  test('all four tests together always leave exactly one cause', () => {
    for (const f of FAULTS) expect(possible(f, TESTS)).toEqual([f])
    for (const c of Object.values(COMMAND)) expect(c.length + 2, c).toBeLessThanOrEqual(35)
  })

  test('only the true cause is ever accepted, and Forward finds it', () => {
    const events: DebugEvent[] = [
      ...TESTS.map((t) => ({ type: 'run', test: t }) as const),
      ...FAULTS.map((fault) => ({ type: 'name', fault }) as const),
    ]
    for (const fault of FAULTS)
      for (const s of reachable(DEBUG[fault], events)) {
        if (s.solved) expect(possible(fault, s.ran)).toEqual([fault])
        expect(toEnd(DEBUG[fault], s).solved).toBe(true)
      }
  })
})

describe('volumes', () => {
  const events: VolumeEvent[] = (['claim', 'pod', 'stop', 'delete', 'clear'] as const).map(
    (type) => ({ type }),
  )
  // Claims can come and go forever, so the search stops after four volumes.
  const states = (machine: (typeof VOLUMES)['Immediate Delete']) =>
    reachable(
      {
        ...machine,
        step: (s, e) => {
          const out = machine.step(s, e)
          return out && out.state.made <= 4 ? out : null
        },
      },
      events,
    )
  test('invariants in every state', () => {
    for (const [name, machine] of Object.entries(VOLUMES))
      for (const s of states(machine)) {
        const bound = s.volumes.filter((v) => v.state === 'Bound')
        expect(bound.map((v) => v.id)).toEqual(s.claim?.volume ? [s.claim.volume] : [])
        if (s.pod) expect(s.claim?.volume).toBeTruthy()
        if (s.claim?.state === 'Terminating') expect(s.pod).toBe(true)
        if (name.endsWith('Delete')) expect(s.volumes.every((v) => v.state === 'Bound')).toBe(true)
      }
  })

  test('Forward ends with a running pod, and Retain gives the data back', () => {
    for (const machine of Object.values(VOLUMES))
      for (const s of states(machine)) expect(toEnd(machine, s).pod).toBe(true)
    const send = (types: VolumeEvent['type'][]) =>
      types.reduce(
        (s, type) => VOLUMES['Immediate Retain'].step(s, { type })?.state ?? s,
        VOLUMES['Immediate Retain'].initial,
      )
    const cycle = ['claim', 'pod', 'stop', 'delete'] as const
    expect(send([...cycle, 'clear', 'claim']).volumes).toEqual([
      { id: 1, data: true, state: 'Bound' },
    ])
    expect(send([...cycle, 'claim']).volumes).toEqual([
      { id: 1, data: true, state: 'Released' },
      { id: 2, data: false, state: 'Bound' },
    ])
  })

  test('the smallest volume that fits', () => {
    expect(pick({ size: 5, mode: 'RWO', cls: 'manual' })?.name).toBe('pv-a')
    expect(pick({ size: 20, mode: 'RWO', cls: 'manual' })?.name).toBe('pv-b')
    expect(pick({ size: 20, mode: 'RWX', cls: 'manual' })).toBeNull()
  })
})

describe('autoscaler', () => {
  const start: HpaState = { load: 170, pods: 3, time: 0, asked: [] }
  const rounds = (s: HpaState, n: number) => Array.from({ length: n }).reduce<HpaState>(round, s)

  test('formula and tolerance', () => {
    expect(desired(4, 90)).toBe(6)
    expect(desired(4, 65)).toBe(4)
    expect(desired(4, 67)).toBe(5)
  })

  test('up at once within the rate limit, down only after the window', () => {
    expect(rounds({ ...start, load: 420 }, 1).pods).toBe(7)
    expect(rounds({ ...start, load: 1200 }, 1).pods).toBe(7)
    const high = rounds({ ...start, load: 1200 }, 2)
    expect(high.pods).toBe(MAX)
    const quiet = { ...high, load: 100 }
    expect(rounds(quiet, 19).pods).toBe(MAX)
    expect(rounds(quiet, 21).pods).toBe(MIN)
  })

  test('Forward ends back at the minimum', () => {
    const { s } = toEnd(AUTOSCALER, AUTOSCALER.initial, skip)
    expect(s.pods).toBe(MIN)
    expect(s.load).toBe(100)
  })
})

describe('screens', () => {
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  test('a ticket cannot be closed on a guess', () => {
    render(<K8sNetworkDebug />)
    click('CoreDNS')
    expect(screen.getByText(/Run another test/)).toBeInTheDocument()
  })

  test('the autoscaler shows its table', () => {
    render(<K8sAutoscaler />)
    click('420m')
    expect(screen.getByText(/How many pods are there after the next round/)).toBeInTheDocument()
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        <K8sGatewayRouting />
        <K8sServicePorts />
        <K8sPathMatch />
        <K8sNetworkDebug />
        <K8sServiceRewrite />
        <K8sDnsSearch />
        <K8sVolumeLifecycle />
        <K8sClaimMatch />
        <K8sAccessModes />
        <K8sAutoscaler />
        <K8sHpaFormula />
        <K8sQuotaAdmission />
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
