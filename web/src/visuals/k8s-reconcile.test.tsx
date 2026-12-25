import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import K8sReconcile, {
  K8sCreatePods,
  K8sGitDrift,
  K8sLabelSelector,
  K8sPodOwners,
} from './k8s-reconcile'
import {
  BARE,
  code,
  counted,
  LOST,
  machine,
  PREDICTIONS,
  readyPods,
  type ClusterEvent,
  type ClusterState,
} from './models/k8s-reconcile'

type Past = History<ClusterState, ClusterEvent>

const APPLY: ClusterEvent = { type: 'apply' }
const MORE: ClusterEvent = { type: 'scale', by: 1 }
const FEWER: ClusterEvent = { type: 'scale', by: -1 }
const DELETE: ClusterEvent = { type: 'delete-pod' }
const LOSE: ClusterEvent = { type: 'lose-node' }
const RECONNECT: ClusterEvent = { type: 'reconnect-node' }
const SKIP: ClusterEvent = { type: 'predict', value: null }

const at = (h: Past) => stateOf(machine, h)
const events = (h: Past) => h.map((entry) => entry.event.type)

/** Lets the controllers work until nobody has anything to do, skipping a prediction. */
function settle(history: Past): Past {
  for (let i = 0; i < 60; i++) {
    const longer = send(machine, history, machine.next(at(history)) ?? SKIP)
    if (longer === history) return history
    history = longer
  }
  throw new Error(`Never settles: ${events(history).join(' ')}`)
}
const then = (history: Past, ...more: ClusterEvent[]) =>
  more.reduce((h, e) => {
    const longer = send(machine, h, e)
    if (longer === h) throw new Error(`Not possible: ${JSON.stringify(e)}`)
    return longer
  }, history)
const steady = () => settle(run(machine, [APPLY]))

describe('k8s-reconcile model', () => {
  test('each actor writes one thing: ReplicaSet, pods, bindings, containers, status', () => {
    const h = steady()
    expect(events(h)).toEqual([
      'apply',
      'sync-deployment',
      'sync-replicaset',
      'schedule',
      'run-containers',
      'report-status',
    ])
    expect(at(h).pods.map((p) => p.node)).toEqual(['node-1', 'node-2', 'node-3'])
    // Running on the node, but the API does not know it yet.
    expect(h[4]?.state.containers).toHaveLength(3)
    expect(h[4]?.state.pods.every((p) => p.phase === 'Pending')).toBe(true)
  })

  test('a deleted pod is replaced by a new one while the old one still terminates', () => {
    const h = then(steady(), DELETE, { type: 'sync-replicaset' })
    expect(at(h).containers.some((c) => c.pod === 'b4x2k')).toBe(true)
    expect(counted(at(h)).map((p) => p.name)).toEqual(['m7q9z', 't8w5c', 'h2v6n'])
    const end = at(settle(h))
    expect(end.pods).toHaveLength(3)
    expect(end.containers.some((c) => c.pod === 'b4x2k')).toBe(false)
  })

  test('a lost node: Unknown after 50 s, evicted 300 s later, and only then replaced', () => {
    const h = settle(then(steady(), LOSE))
    const lost = h.slice(6)
    expect(events(lost)).toEqual([
      'lose-node',
      'predict',
      'mark-unknown',
      'evict',
      'sync-replicaset',
      'schedule',
      'run-containers',
      'report-status',
    ])
    expect(lost[2]?.state).toMatchObject({ silent: 50, ready: 'Unknown' })
    expect(counted(lost[2]?.state ?? machine.initial)).toHaveLength(3)
    expect(lost[3]?.state.silent).toBe(350)
    expect(lost[3]?.state.prediction?.revealed).toBe(false)
    expect(lost[4]?.state.prediction?.revealed).toBe(true)
    // The cut-off node still runs the old container, and its object stays Terminating.
    expect(at(h).containers).toHaveLength(4)
    expect(
      at(h)
        .pods.filter((p) => p.deleting)
        .map((p) => p.node),
    ).toEqual([LOST])
    const back = at(settle(then(h, RECONNECT)))
    expect(back.containers).toHaveLength(3)
    expect(back.pods).toHaveLength(3)
  })

  test('a node that returns before the eviction keeps its pod', () => {
    const h = then(steady(), LOSE, SKIP, { type: 'mark-unknown' })
    expect(readyPods(at(h))).toBe(2)
    const back = at(settle(then(h, RECONNECT)))
    expect(back.created).toBe(3)
    expect(readyPods(back)).toBe(3)
  })

  test('until the node is tainted, the scheduler may still pick it', () => {
    const early = at(then(steady(), DELETE, LOSE, { type: 'sync-replicaset' }))
    expect(early.ready).toBe('True')
    const late = settle(then(steady(), LOSE))
    const scaled = at(settle(then(late, MORE, MORE)))
    expect(counted(scaled).some((p) => p.node === LOST)).toBe(false)
  })

  test('scaling down deletes the not-ready pod first; apply restores the file', () => {
    const unknown = then(steady(), LOSE, SKIP, { type: 'mark-unknown' })
    const fewer = at(then(unknown, FEWER, { type: 'sync-deployment' }, { type: 'sync-replicaset' }))
    expect(fewer.pods.filter((p) => p.deleting).map((p) => p.node)).toEqual([LOST])
    const applied = at(settle(then(settle(then(steady(), MORE, MORE)), APPLY)))
    expect(applied.deployment).toBe(3)
    expect(applied.pods).toHaveLength(3)
  })

  test('the selector decides ownership: a relabelled pod is released, then adopted again', () => {
    const released = settle(then(steady(), { type: 'relabel', on: true }))
    expect(at(released).pods).toHaveLength(4)
    expect(at(released).pods.find((p) => p.name === 'b4x2k')?.owned).toBe(false)
    const adopted = at(settle(then(released, { type: 'relabel', on: false })))
    expect(adopted.pods).toHaveLength(3)
    expect(adopted.pods.every((p) => p.owned)).toBe(true)
  })

  test('nobody replaces a bare pod', () => {
    const h = settle(then(steady(), { type: 'run-bare-pod' }))
    const end = at(settle(then(h, { type: 'delete-pod', pod: BARE })))
    expect(end.pods.some((p) => p.name === BARE)).toBe(false)
    expect(end.created).toBe(3)
  })

  // Level-triggered control: whatever happened, and in whatever order, the loops end with
  // the wanted number of ready pods on connected nodes and no container left over there.
  test('converges after every sequence of up to five events', () => {
    const all: ClusterEvent[] = [MORE, FEWER, APPLY, DELETE, LOSE, RECONNECT]
    const failures: string[] = []
    let checked = 0
    const visit = (h: Past, depth: number) => {
      const end = at(settle(h))
      const live = end.pods.filter((p) => !p.deleting)
      const here = end.containers.filter((c) => end.silent === null || c.node !== LOST)
      const ips = live.map((p) => p.ip)
      const ok =
        end.replicaSet === end.deployment &&
        readyPods(end) === end.deployment &&
        live.length === end.deployment &&
        here.length === end.deployment &&
        new Set(ips).size === ips.length &&
        new Set(end.pods.map((p) => p.name)).size === end.pods.length &&
        (end.silent === null || live.every((p) => p.node !== LOST))
      if (!ok) failures.push(events(h).join(' '))
      checked++
      if (depth === 0) return
      const next = machine.next(at(h))
      for (const e of next ? [...all, next] : all) {
        const longer = send(machine, h, e)
        if (longer !== h) visit(longer, depth - 1)
      }
    }
    visit(run(machine, [APPLY]), 5)
    visit(steady(), 5)
    expect(failures).toEqual([])
    expect(checked).toBeGreaterThan(1000)
  })

  test('the code fits the panel and marks the command of the last action', () => {
    for (const e of [APPLY, MORE, DELETE]) {
      const h = e === APPLY ? run(machine, [APPLY]) : then(steady(), e)
      const { lines, current } = code(h)
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
      expect(current.length).toBeGreaterThan(0)
    }
    const { lines, current } = code(settle(then(steady(), DELETE)))
    expect(lines.at(-1)).toBe('  orders-api-6c9d7f5b8-b4x2k')
    expect(current).toEqual([])
    expect(PREDICTIONS.options).toContain(PREDICTIONS.answer)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-reconcile visual', () => {
  afterEach(() => vi.useRealTimers())

  test('losing a node asks for a prediction and shows the old container still running', async () => {
    const { container } = render(<K8sReconcile />)
    for (let i = 0; i < 6; i++) fireEvent.click(button('Forward'))
    expect(readout('pods ready')).toBe('3')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')

    fireEvent.click(button('Lose node-2'))
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'After about 50 s' }))
    fireEvent.click(button('Lock in'))
    for (let i = 0; i < 6; i++) fireEvent.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You said: After about 50 s.')
    expect(place('etcd').getByText('Terminating')).toBeInTheDocument()
    expect(place('node-2').getByText('m7q9z')).toBeInTheDocument()
    expect(readout('containers really running')).toBe('4')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('Back restores the exact picture, and Reset the start', () => {
    const { container } = render(<K8sReconcile />)
    const scene = () =>
      container.querySelector('.scene')?.innerHTML.replaceAll(' data-moved=""', '')
    const start = scene()
    for (let i = 0; i < 6; i++) fireEvent.click(button('Forward'))
    const before = scene()
    fireEvent.click(button('Delete a pod'))
    expect(scene()).not.toBe(before)
    fireEvent.click(button('Back'))
    expect(scene()).toBe(before)
    fireEvent.click(button('Reset'))
    expect(scene()).toBe(start)
  })

  test('Play runs until the cluster is steady, then stops', () => {
    vi.useFakeTimers()
    render(<K8sReconcile />)
    fireEvent.click(button('Play'))
    for (let i = 0; i < 10; i++) act(() => vi.advanceTimersByTime(3000))
    expect(readout('pods ready')).toBe('3')
    expect(button('Play')).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('small views for the Learn steps', () => {
  const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
  const REACT = 'Let the cluster react'

  test('k8s-create-pods: no part can act before the one ahead of it', async () => {
    const { container } = render(<K8sCreatePods />)
    expect(button('Scheduler')).toHaveAttribute('aria-disabled', 'true')
    press('ReplicaSet controller', 'Scheduler', 'Kubelets')
    expect(place('etcd').getAllByText('Pending')).toHaveLength(3)
    press('Kubelets report')
    expect(place('etcd').getAllByText('Running, ready')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-pod-owners: only the owned pod comes back', async () => {
    const { container } = render(<K8sPodOwners />)
    press(`Delete ${BARE}`, REACT, REACT)
    expect(place('etcd').queryByText(BARE)).toBeNull()
    expect(button(REACT)).toHaveAttribute('aria-disabled', 'true')
    press('Delete an orders-api pod', REACT)
    expect(place('etcd').getByText('h2v6n')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-label-selector: the pod leaves the Service and the ReplicaSet', async () => {
    const { container } = render(<K8sLabelSelector />)
    press('Change a label')
    expect(place('Service endpoints').queryByText(/b4x2k/)).toBeNull()
    press(REACT)
    expect(place('etcd').getByText('h2v6n')).toBeInTheDocument()
    expect(place('etcd').getByText('b4x2k')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-git-drift: scaling drifts from the file, apply undoes it', async () => {
    const { container } = render(<K8sGitDrift />)
    press('kubectl scale: one more')
    expect(place('etcd').getByText('differs from Git')).toBeInTheDocument()
    press('kubectl apply -f')
    expect(place('etcd').queryByText('differs from Git')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })
})
