import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { reachable, toEnd } from '../test/reachable'
import { seriousViolations } from '../test/axe'
import K8sClusterUpgrade, { K8sVersionSkew } from './k8s-cluster-upgrade'
import K8sHaControlPlane, { K8sLeaderLease, K8sQuorumSize } from './k8s-ha-control-plane'
import K8sKubeadmBootstrap, { K8sJoinToken, K8sStaticPods } from './k8s-kubeadm-bootstrap'
import K8sRbacCheck, { K8sApiGates, K8sRoleReach } from './k8s-rbac-check'
import {
  alive,
  CALLS,
  check,
  HA,
  hasQuorum,
  quorum,
  REQUESTS,
  RESOURCES,
  SIZES,
  survives,
  type HaEvent,
  type Resource,
} from './models/k8s-control-plane'
import {
  BOOTSTRAP,
  KUBELETS,
  nodeReady,
  NODES,
  skew,
  UPGRADE,
  WORKERS,
  type BootEvent,
  type UpgradeEvent,
} from './models/k8s-setup'

const skip = { type: 'predict', value: null } as const

describe('bootstrap', () => {
  const events: (BootEvent | typeof skip)[] = [
    { type: 'init' },
    { type: 'network' },
    { type: 'day' },
    { type: 'token' },
    ...WORKERS.map((node) => ({ type: 'join', node }) as const),
    skip,
  ]
  const states = reachable(BOOTSTRAP, events)

  test('nobody joins without a cluster, and no node is Ready without a network', () => {
    for (const { s } of states) {
      if (!s.init) expect(s.joined).toEqual([])
      expect(nodeReady(s)).toBe(s.init && s.network)
      for (const line of s.shell) expect(line.length, line).toBeLessThanOrEqual(38)
    }
  })

  test('Forward always ends with three Ready nodes', () => {
    for (const state of states) {
      const { s } = toEnd(BOOTSTRAP, state, skip)
      expect(s.joined).toHaveLength(2)
      expect(nodeReady(s)).toBe(true)
    }
  })
})

describe('upgrade', () => {
  const events: (UpgradeEvent | typeof skip)[] = [
    { type: 'apply' },
    ...NODES.flatMap((node) =>
      (['drain', 'kubelet', 'uncordon'] as const).map((type) => ({ type, node })),
    ),
    skip,
  ]
  const states = reachable(UPGRADE, events)

  test('the rules hold in every state', () => {
    for (const { s } of states) {
      for (const n of NODES) expect(s.kubelet[n]).toBeLessThanOrEqual(s.api)
      // The app never runs on a node that is in maintenance.
      for (const p of s.pods) {
        expect(p).not.toBe('cp1')
        expect(s.cordoned).not.toContain(p)
      }
    }
  })

  test('Forward ends upgraded, with nothing cordoned, from every state', () => {
    for (const state of states) {
      const { s } = toEnd(UPGRADE, state, skip)
      expect(Object.values(s.kubelet)).toEqual([37, 37, 37])
      expect(s.cordoned).toEqual([])
    }
  })

  test('version skew', () => {
    expect(KUBELETS.filter((k) => skew(k).ok)).toEqual(['37', '36', '35', '34'])
  })
})

describe('high availability', () => {
  test('quorum and tolerated failures', () => {
    expect([1, 2, 3, 4, 5].map(quorum)).toEqual([1, 2, 2, 3, 3])
    expect([1, 2, 3, 4, 5].map(survives)).toEqual([0, 0, 1, 1, 2])
  })

  test('a running node holds the lease exactly while there is a majority', () => {
    for (const size of SIZES) {
      const machine = HA[size]
      let states = [machine.initial]
      // Every combination of stopped nodes, without the ever-growing replica count.
      for (let node = 0; node < Number(size); node++)
        states = states.flatMap((s) => {
          const event: HaEvent = { type: 'toggle', node }
          const next = machine.step(s, event)?.state
          return next ? [s, next] : [s]
        })
      for (const state of states) {
        const { s } = state
        expect(s.holder !== null).toBe(hasQuorum(s))
        if (s.holder !== null) expect(s.up[s.holder]).toBe(true)
        const written = machine.step(state, { type: 'write' })?.state.s
        expect(written?.result).toBe(alive(s) >= quorum(s.up.length) ? 'saved' : 'failed')
        expect(toEnd(machine, state, skip).s.result).toBe('saved')
      }
    }
  })
})

describe('rbac', () => {
  const all = new Set<Resource>(RESOURCES)
  const allowed = (rules: Parameters<typeof check>[0]) =>
    REQUESTS.filter((r) => check(rules, r).allowed).map((r) => r.id)

  test('the binding sets the reach', () => {
    const inBi = ['pods-bi', 'logs-bi']
    expect(allowed({ role: 'Role', resources: all, binding: 'RoleBinding' })).toEqual(inBi)
    expect(allowed({ role: 'ClusterRole', resources: all, binding: 'RoleBinding' })).toEqual(inBi)
    expect(allowed({ role: 'ClusterRole', resources: all, binding: 'ClusterRoleBinding' })).toEqual(
      REQUESTS.map((r) => r.id),
    )
    expect(allowed({ role: 'Role', resources: all, binding: 'ClusterRoleBinding' })).toEqual([])
    expect(allowed({ role: 'ClusterRole', resources: all, binding: 'none' })).toEqual([])
  })

  test('pods does not include pods/log', () => {
    const rules = { role: 'Role', resources: new Set<Resource>(['pods']), binding: 'RoleBinding' }
    expect(allowed(rules as Parameters<typeof check>[0])).toEqual(['pods-bi'])
  })

  test('shown output fits the panel', () => {
    for (const { lines } of Object.values(CALLS))
      for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(34)
  })
})

describe('screens', () => {
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

  test('bootstrap: a join before init finds no cluster', () => {
    render(<K8sKubeadmBootstrap />)
    click('Join worker-1')
    expect(screen.getByText(/There is no cluster to join/)).toBeInTheDocument()
    click('kubeadm init on cp1')
    expect(screen.getByText(/The question was/)).toBeInTheDocument()
  })

  test('upgrade: a kubelet before the control plane is stopped', () => {
    render(<K8sClusterUpgrade />)
    click('Upgrade the kubelet')
    expect(screen.getByText(/must never be newer/)).toBeInTheDocument()
    expect(screen.getByText('Last command, stopped by a rule')).toBeInTheDocument()
  })

  test('high availability: two of three stopped means no change is saved', () => {
    render(<K8sHaControlPlane />)
    click('Stop cp1')
    click('Stop cp2')
    click('Add one orders-api pod')
    expect(screen.getAllByText(/The change is refused/).length).toBeGreaterThan(0)
  })

  test('rbac: the default rules miss a binding', () => {
    render(<K8sRbacCheck />)
    expect(screen.getByText(/No binding names the account/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'RoleBinding in bi' }))
    expect(screen.getByText(/pods\/log is a resource of its own/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'pods/log' }))
    expect(screen.getByText(/the answer is yes/)).toBeInTheDocument()
  })

  test('small views react', () => {
    render(<K8sStaticPods />)
    click('Move etcd.yaml away')
    expect(screen.getByText('etcd is stopped')).toBeInTheDocument()
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        <K8sKubeadmBootstrap />
        <K8sStaticPods />
        <K8sJoinToken />
        <K8sClusterUpgrade />
        <K8sVersionSkew />
        <K8sHaControlPlane />
        <K8sLeaderLease />
        <K8sQuorumSize />
        <K8sRbacCheck />
        <K8sApiGates />
        <K8sRoleReach />
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
