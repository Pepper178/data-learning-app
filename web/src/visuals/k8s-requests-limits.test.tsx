import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sRequestsLimits, {
  K8sEvictionOrder,
  K8sLimitEffects,
  K8sNodeRules,
  K8sPaperFull,
} from './k8s-requests-limits'
import { run, send, stateOf } from './kit/sim'
import {
  cpuGiven,
  evictionOrder,
  heldGib,
  MACHINE,
  NODE,
  NODES,
  pressure,
  qos,
  requested,
  usedGib,
  victim,
  type Event,
} from './models/k8s-requests-limits'
import { paper, PAPER, quota, SPEC } from './models/k8s-requests-views'
import type { PredictEvent } from './models/predict-once'

type Any = Event | PredictEvent
const SKIP: Any = { type: 'predict', value: null }
const CHANGES: readonly Any[] = [
  { type: 'fill' },
  { type: 'exec-memory' },
  { type: 'exec-cpu' },
  { type: 'resize' },
]

/** Forward until nobody has anything to do, skipping the prediction. */
function finish(events: readonly Any[] = []) {
  let history = run(MACHINE, events)
  for (let i = 0; i < 40; i++) {
    const longer = send(MACHINE, history, MACHINE.next(stateOf(MACHINE, history)) ?? SKIP)
    if (longer === history) return history
    history = longer
  }
  throw new Error('never settles')
}
const podIn = (name: string, events: readonly Any[]) =>
  stateOf(MACHINE, run(MACHINE, events)).s.pods.find((p) => p.name === name)

describe('k8s-requests-limits model', () => {
  const five = Array<Any>(5).fill({ type: 'schedule' })

  test('a pod is Pending on nodes that are half idle, and fits after its request is lowered', () => {
    const s = stateOf(MACHINE, run(MACHINE, five)).s
    expect(s.pods.find((p) => p.name === 'trino-worker')?.status).toBe('unschedulable')
    expect(s.output.join('\n')).toContain('2 Insufficient memory')
    for (const node of NODES) expect(usedGib(s, node)).toBeLessThan(NODE.gib / 2)
    expect(podIn('trino-worker', [...five, { type: 'resize' }, { type: 'schedule' }])?.node).toBe(
      'node-1',
    )
  })

  test('over the memory limit the container is killed and restarts on the same node', () => {
    const events: Any[] = [...five, { type: 'exec-memory' }, { type: 'oom-kill' }]
    expect(podIn('spark-exec-1', events)).toMatchObject({ status: 'oom-killed', node: 'node-2' })
    expect(podIn('spark-exec-1', [...events, { type: 'restart' }])).toMatchObject({
      status: 'running',
      node: 'node-2',
      restarts: 1,
    })
  })

  test('a container never holds more than its memory limit, it only asks for more', () => {
    const p = podIn('spark-exec-1', [...five, { type: 'exec-memory' }])
    expect(p?.wants.gib).toBe(17)
    expect(p && heldGib(p)).toBe(16)
  })

  test('over the CPU limit it only gets less', () => {
    const p = podIn('spark-exec-1', [...five, { type: 'exec-cpu' }])
    expect(p?.status).toBe('running')
    expect(p && cpuGiven(p)).toBe(4)
  })

  test('the largest excess over the request goes first, whatever the class', () => {
    const order = evictionOrder([
      { name: 'guaranteed', request: 8, use: 8 },
      { name: 'best-effort', request: 0, use: 2 },
      { name: 'burstable-over', request: 4, use: 9 },
      { name: 'burstable-within', request: 6, use: 1 },
    ])
    expect(order.map((p) => p.name).slice(0, 2)).toEqual(['burstable-over', 'best-effort'])
    expect(qos(null, null)).toBe('BestEffort')
    expect(qos({ cpu: 1, gib: 1 }, null)).toBe('Burstable')
    expect(qos({ cpu: 1, gib: 1 }, { cpu: 1, gib: 1 })).toBe('Guaranteed')
  })

  test('Forward asks once and evicts the notebook', () => {
    const { s, question } = stateOf(MACHINE, finish())
    expect(s.pods.filter((p) => p.status === 'evicted').map((p) => p.name)).toEqual(['notebook'])
    expect(question).toMatchObject({ answer: 'notebook', revealed: true })
  })

  // Whatever the learner does, and in whatever order.
  test('holds after every sequence of changes', () => {
    let checked = 0
    const visit = (events: readonly Any[], depth: number) => {
      const history = run(MACHINE, events)
      const { s } = stateOf(MACHINE, history)
      checked++
      for (const node of NODES) {
        expect(requested(s, node).gib).toBeLessThanOrEqual(NODE.gib)
        expect(requested(s, node).cpu).toBeLessThanOrEqual(NODE.cpu)
        expect(usedGib(s, node)).toBeLessThanOrEqual(NODE.gib)
      }
      const first = s.pods.find((p) => p.name === victim(s))
      if (first) expect(first.wants.gib).toBeGreaterThan(first.requests?.gib ?? 0)
      expect(s.pods.find((p) => p.name === 'postgres')?.status).not.toBe('evicted')
      for (const line of s.output) expect(line.length).toBeLessThanOrEqual(34)
      const end = stateOf(MACHINE, finish(events)).s
      expect(pressure(end)).toBeNull()
      expect(end.pods.some((p) => p.status === 'oom-killed')).toBe(false)
      if (depth === 0) return
      const next = MACHINE.next(stateOf(MACHINE, history)) ?? SKIP
      for (const e of [...CHANGES, next])
        if (send(MACHINE, history, e) !== history) visit([...events, e], depth - 1)
    }
    visit([], 9)
    expect(checked).toBeGreaterThan(100)
  })
})

describe('small models', () => {
  test('the CPU quota: 8 threads on a limit of 4 run half of each period', () => {
    expect(quota(8)).toEqual({ runsMs: 50, pausedMs: 50 })
    expect(quota(4)).toEqual({ runsMs: 100, pausedMs: 0 })
  })

  test('requests never exceed the node, however many pods are Pending', () => {
    for (const r of PAPER.requests) {
      const p = paper(r)
      expect(p.requested).toBeLessThanOrEqual(PAPER.nodeGib)
      expect(p.placed + p.pending).toBe(PAPER.pods)
    }
    expect(PAPER.requests.map((r) => paper(r).short)).toEqual([true, true, false, false, false])
    for (const line of Object.values(SPEC).flat()) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-requests-limits visuals', () => {
  test('the eviction asks for a prediction and shows who was evicted', async () => {
    const { container } = render(<K8sRequestsLimits />)
    for (let i = 0; i < 5; i++) fireEvent.click(button('Forward'))
    expect(place('Pods without a node').getByText('Pending: no node fits')).toBeInTheDocument()
    for (let i = 0; i < 3; i++) fireEvent.click(button('Forward'))
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'postgres' }))
    fireEvent.click(button('Lock in'))
    fireEvent.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You said: postgres. Result: notebook')
    expect(place('Pods without a node').getByText('Evicted')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-limit-effects: threads throttle, memory kills', async () => {
    const { container } = render(<K8sLimitEffects />)
    expect(screen.getByText('throttled')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider', { name: 'Memory it asks for' }), {
      target: { value: '9' },
    })
    expect(screen.getByText('OOMKilled')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-paper-full: a smaller request places more pods', async () => {
    const { container } = render(<K8sPaperFull />)
    expect(place('Pending').getAllByText(/^etl-/)).toHaveLength(6)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2' } })
    expect(place('Pending').getAllByText(/^etl-/)).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-eviction-order: only pods above their request are evicted', async () => {
    const { container } = render(<K8sEvictionOrder />)
    fireEvent.click(button('Evict one pod'))
    expect(place('Evicted, first to last').getByText('csv-import')).toBeInTheDocument()
    fireEvent.click(button('Evict one pod'))
    expect(place('Evicted, first to last').getByText('debug-shell')).toBeInTheDocument()
    expect(button('Evict one pod')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-node-rules: a toleration allows, a label narrows', async () => {
    const { container } = render(<K8sNodeRules />)
    expect(place('gpu-1').getByText('taint not tolerated')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Toleration' }))
    expect(screen.getAllByText('may land')).toHaveLength(3)
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }))
    expect(place('node-1').getByText('label differs')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
