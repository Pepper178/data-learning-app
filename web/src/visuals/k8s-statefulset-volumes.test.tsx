import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sStatefulsetVolumes, {
  K8sClaimBinding,
  K8sConfigUpdate,
  K8sOrderedPods,
  K8sSecretReaders,
} from './k8s-statefulset-volumes'
import { run, send, stateOf } from './kit/sim'
import { ENCODED, ORDER, PLAIN, stored, terminal } from './models/k8s-config-views'
import { cluster, FATE, manifest, type Event, type Setup } from './models/k8s-statefulset-volumes'
import type { PredictEvent } from './models/predict-once'

type Any = Event | PredictEvent
const SKIP: Any = { type: 'predict', value: null }
const SETUPS: Setup[] = (['StatefulSet', 'Deployment'] as const).flatMap((kind) =>
  (['claim', 'emptyDir'] as const).map((volume) => ({ kind, volume })),
)

/** Lets the cluster work until nobody has anything to do. */
function settle(setup: Setup, events: readonly Any[] = []) {
  const machine = cluster(setup)
  let history = run(machine, events)
  for (let i = 0; i < 40; i++) {
    const longer = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
    if (longer === history) return history
    history = longer
  }
  throw new Error('never settles')
}

describe('k8s-statefulset-volumes model', () => {
  const afterDelete = (setup: Setup) => {
    const steady = settle(setup).map((h) => h.event)
    const history = settle(setup, [...steady, { type: 'delete' }])
    const last = history.at(-1)
    if (!last) throw new Error('no history')
    return last.state
  }

  test('only a StatefulSet with claims gives name and data back', () => {
    const sts = afterDelete({ kind: 'StatefulSet', volume: 'claim' })
    expect(sts.s.pods.map((p) => p.name).toSorted()).toEqual(['kafka-0', 'kafka-1'])
    expect(sts.question).toMatchObject({ answer: FATE.data, revealed: true })
    const dir = afterDelete({ kind: 'StatefulSet', volume: 'emptyDir' })
    expect(dir.s.pods.map((p) => p.name).toSorted()).toEqual(['kafka-0', 'kafka-1'])
    expect(dir.question).toMatchObject({ answer: FATE.nothing, revealed: true })
    const deploy = afterDelete({ kind: 'Deployment', volume: 'emptyDir' })
    expect(deploy.question).toMatchObject({ answer: FATE.nothing, revealed: true })
    const shared = afterDelete({ kind: 'Deployment', volume: 'claim' })
    expect(shared.question).toMatchObject({ answer: FATE.stuck, revealed: true })
    expect(shared.s.pods.filter((p) => p.status === 'running')).toHaveLength(1)
  })

  test('the random names of a Deployment stay different, however often it is scaled', () => {
    const setup: Setup = { kind: 'Deployment', volume: 'claim' }
    let events: Any[] = settle(setup).map((h) => h.event)
    for (let i = 0; i < 10; i++)
      for (const to of [1, 2] as const) {
        events = settle(setup, [...events, { type: 'scale', to }]).map((h) => h.event)
        const names = stateOf(cluster(setup), run(cluster(setup), events)).s.pods.map((p) => p.name)
        expect(new Set(names).size).toBe(names.length)
      }
  })

  test('the disk follows the pod to another node', () => {
    const setup: Setup = { kind: 'StatefulSet', volume: 'claim' }
    const before = settle(setup)
      .at(-1)
      ?.state.s.claims.find((c) => c.name === 'data-kafka-1')
    const after = afterDelete(setup).s.claims.find((c) => c.name === 'data-kafka-1')
    expect(after?.volume).toBe(before?.volume)
    expect(after?.node).not.toBe(before?.node)
  })

  test.each(SETUPS)('$kind with $volume holds after every sequence', (setup) => {
    const machine = cluster(setup)
    let checked = 0
    const visit = (events: readonly Any[], depth: number) => {
      const history = run(machine, events)
      const { s } = stateOf(machine, history)
      checked++
      // A ReadWriteOnce disk is used from one node only.
      for (const c of s.claims) {
        const nodes = new Set(
          s.pods.filter((p) => p.status === 'running' && p.claim === c.name).map((p) => p.node),
        )
        expect(nodes.size).toBeLessThanOrEqual(1)
        if (nodes.size === 1) expect(nodes.has(c.node)).toBe(true)
      }
      expect(new Set(s.pods.map((p) => p.name)).size).toBe(s.pods.length)
      expect(s.pods.length).toBeLessThanOrEqual(2)
      // Data on a claimed disk is never lost.
      const before = history.at(-2)?.state.s.claims.filter((c) => c.data) ?? []
      for (const c of before) expect(s.claims.find((x) => x.name === c.name)?.data).toBe(c.data)
      const end = settle(setup, events).at(-1)?.state.s
      if (end && !(setup.kind === 'Deployment' && setup.volume === 'claim'))
        expect(end.pods.filter((p) => p.status === 'running')).toHaveLength(end.replicas)
      if (depth === 0) return
      const next = machine.next(stateOf(machine, history)) ?? SKIP
      const all: Any[] = [
        { type: 'delete' },
        { type: 'scale', to: 1 },
        { type: 'scale', to: 2 },
        next,
      ]
      for (const e of all)
        if (send(machine, history, e) !== history) visit([...events, e], depth - 1)
    }
    visit([], 9)
    expect(checked).toBeGreaterThan(15)
    for (const line of manifest(setup, 2)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('kubectl shows base64, etcd holds plain text until it is encrypted', () => {
    expect(atob(ENCODED)).toBe(PLAIN)
    expect(stored(false)).toContain(PLAIN)
    expect(stored(false)).not.toContain(ENCODED)
    expect(stored(true)).not.toContain(PLAIN)
    for (const line of [...terminal(true), ...terminal(false)])
      expect(line.length).toBeLessThanOrEqual(34)
  })

  test('scaling says what the controller will do, and removes a pod that is not ready too', () => {
    const one = { type: 'scale', to: 1 } as const
    expect(run(ORDER, [one]).at(-1)?.note).toContain('nothing to add or remove')
    const starting = run(ORDER, [{ type: 'work' }, one, { type: 'work' }])
    expect(stateOf(ORDER, starting).pods.map((p) => p.id)).toEqual([0])
  })

  test('a StatefulSet never has two members starting at once', () => {
    let history = run(ORDER, [])
    for (const e of [
      'work',
      'work',
      'work',
      'work',
      1,
      'work',
      'work',
      3,
      'work',
      'work',
    ] as const) {
      history = send(ORDER, history, e === 'work' ? { type: e } : { type: 'scale', to: e })
      const { pods, claims } = stateOf(ORDER, history)
      expect(pods.filter((p) => !p.ready).length).toBeLessThanOrEqual(1)
      expect(pods.map((p) => p.id)).toEqual(pods.map((_, i) => i))
      expect(claims).toBeGreaterThanOrEqual(pods.length)
    }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-statefulset-volumes visuals', () => {
  test('the replacement comes back to its disk', async () => {
    const { container } = render(<K8sStatefulsetVolumes />)
    for (let i = 0; i < 6; i++) press('Forward')
    press('Delete the newest running pod')
    fireEvent.click(screen.getByRole('radio', { name: FATE.nothing }))
    press('Lock in')
    for (let i = 0; i < 3; i++) press('Forward')
    expect(screen.getByRole('status')).toHaveTextContent(`Result: ${FATE.data}`)
    expect(place('Claims and their disks').getByText('attached to node-3')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a Deployment with one claim cannot run on two nodes', () => {
    render(<K8sStatefulsetVolumes />)
    fireEvent.click(screen.getByRole('radio', { name: 'Deployment' }))
    for (let i = 0; i < 3; i++) press('Forward')
    expect(place('node-2').getByText('Multi-Attach error')).toBeInTheDocument()
  })

  test('k8s-config-update: the file follows, the environment needs a restart', async () => {
    const { container } = render(<K8sConfigUpdate />)
    press('Change the ConfigMap', 'Wait about a minute')
    expect(place('Pod with a file').getByText('1000')).toBeInTheDocument()
    expect(place('Pod with env').getByText('old value')).toBeInTheDocument()
    press('Restart both pods')
    expect(place('Pod with env').getByText('1000')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-secret-readers: each protection stops one reader', async () => {
    const { container } = render(<K8sSecretReaders />)
    press('Encryption at rest')
    expect(screen.getByText('unreadable')).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`^${PLAIN}`))).toBeInTheDocument()
    press('RBAC: only the app may get it')
    expect(screen.queryByText(new RegExp(`^${PLAIN}`))).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-claim-binding: the claim keeps the disk without a pod', async () => {
    const { container } = render(<K8sClaimBinding />)
    press('Create the claim')
    expect(screen.getByText('no disk')).toBeInTheDocument()
    press('Create the pod')
    expect(button('Delete the claim')).toHaveAttribute('aria-disabled', 'true')
    press('Delete the pod')
    expect(screen.getByText('Bound')).toBeInTheDocument()
    press('Delete the claim')
    expect(screen.getByText('no disk')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-ordered-pods: scaling down keeps the claims', async () => {
    const { container } = render(<K8sOrderedPods />)
    const WORK = 'Let the controller work'
    press(WORK, WORK, WORK, WORK, 'Scale to 1', WORK, WORK)
    expect(place('StatefulSet pg').queryByText('pg-1')).toBeNull()
    expect(place('Claims').getAllByText(/^data-pg-/)).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })
})
