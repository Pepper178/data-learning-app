import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sRollingUpdate, {
  K8sDrainBudget,
  K8sProbeEffects,
  K8sServiceAddress,
  K8sSurgeMath,
} from './k8s-rolling-update'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  counted,
  endpoints,
  leastReady,
  DEFAULTS,
  mostPods,
  podName,
  REPLICAS,
  rollout,
  type Event,
} from './models/k8s-rolling-update'
import { DRAIN, PROBES, quarter } from './models/k8s-service-views'
import type { PredictEvent } from './models/predict-once'

type Any = Event | PredictEvent
const POD = { version: 'v2', ready: true, deleting: false } as const
const SKIP: Any = { type: 'predict', value: null }

/** Every state from here until nobody can act. */
function play(machine: ReturnType<typeof rollout>, events: readonly Any[] = []) {
  let history = run(machine, events)
  const seen = [stateOf(machine, history)]
  for (let i = 0; i < 60; i++) {
    const longer = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
    if (longer === history) return seen
    history = longer
    seen.push(stateOf(machine, history))
  }
  throw new Error('never settles')
}
const ALL = [0, 1, 2].flatMap((surge) =>
  [0, 1, 2].flatMap((unavailable) => [false, true].map((bad) => ({ surge, unavailable, bad }))),
)

describe('k8s-rolling-update model', () => {
  test.each(ALL)('surge $surge, unavailable $unavailable, bad $bad', (c) => {
    const seen = play(rollout(c))
    const end = seen.at(-1)
    if (!end) throw new Error('no states')
    for (const { s } of seen) {
      expect(counted(s).length).toBeLessThanOrEqual(mostPods(c))
      expect(endpoints(s).length).toBeGreaterThanOrEqual(leastReady(c))
      if (c.bad) expect(endpoints(s).every((p) => p.version === 'v1')).toBe(true)
    }
    if (c.surge + c.unavailable === 0) {
      expect(end.s.rejected).toBe(true)
      return
    }
    // The prediction is the lowest number of endpoints that was really on the screen.
    const lowest = Math.min(...seen.map(({ s }) => endpoints(s).length))
    expect(end.question).toMatchObject({ answer: String(lowest), revealed: true })
    expect(end.s.overdue).toBe(c.bad)
    if (!c.bad) expect(end.s.pods.map((p) => p.version)).toEqual(Array(REPLICAS).fill('v2'))
  })

  test('undo returns to four v1 pods from every moment of every rollout', () => {
    for (const c of ALL) {
      const machine = rollout(c)
      let history = run(machine, [])
      for (let i = 0; i < 30; i++) {
        const undone = send(machine, history, { type: 'undo' })
        if (undone !== history) {
          const seen = play(
            machine,
            undone.map((h) => h.event),
          )
          for (const { s } of seen) {
            expect(counted(s).length).toBeLessThanOrEqual(mostPods(c))
            expect(endpoints(s).length).toBeGreaterThanOrEqual(leastReady(c))
          }
          const end = seen.at(-1)?.s
          expect(end && endpoints(end).map((p) => p.version)).toEqual(Array(REPLICAS).fill('v1'))
          expect(end?.pods).toHaveLength(REPLICAS)
        }
        history = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
      }
    }
  })

  test('the manifest fits the panel', () => {
    for (const line of code(stateOf(rollout(DEFAULTS), []).s))
      expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('25 % rounds up for surge and down for unavailable', () => {
    expect(quarter(1)).toEqual({ surge: 1, unavailable: 0, most: 2, least: 1 })
    expect(quarter(5)).toEqual({ surge: 2, unavailable: 1, most: 7, least: 4 })
  })

  test('the drain never leaves fewer pods available than the budget', () => {
    let history = run(DRAIN, [])
    for (const type of ['evict', 'evict', 'ready', 'evict', 'evict', 'ready', 'evict'] as const) {
      history = send(DRAIN, history, { type })
      expect(stateOf(DRAIN, history).pods.filter((p) => p.ready).length).toBeGreaterThanOrEqual(2)
    }
    expect(stateOf(DRAIN, history).pods.every((p) => p.node === 3)).toBe(true)
  })
})

test('pod names stay different after many rollouts', () => {
  expect(new Set(Array.from({ length: 60 }, (_, id) => podName({ ...POD, id }))).size).toBe(60)
})

test('a startup probe holds off liveness; it does not promise that nothing restarts', () => {
  expect(PROBES.intro).not.toContain('nothing can restart')
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-rolling-update visuals', () => {
  test('a bad version stalls, keeps serving, and undo removes it', async () => {
    const { container } = render(<K8sRollingUpdate />)
    press('v2 fails its readiness probe', 'Forward')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('radio', { name: '4' }))
    press('Lock in')
    for (let i = 0; i < 8; i++) press('Forward')
    expect(container.querySelector('.predict')).toHaveTextContent('You said: 4. Result: 3')
    expect(screen.getAllByText('never ready')).toHaveLength(2)
    expect(place('Service endpoints').getAllByText(/v1-/)).toHaveLength(3)
    press('kubectl rollout undo')
    for (let i = 0; i < 8; i++) press('Forward')
    expect(place('Service endpoints').getAllByText(/v1-/)).toHaveLength(4)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-service-address: a new pod IP, the same Service IP', async () => {
    const { container } = render(<K8sServiceAddress />)
    press('Call the Service', 'Replace a pod')
    expect(screen.getByText('not ready')).toBeInTheDocument()
    expect(place('Service dq-api').getByText('always 10.96.14.20')).toBeInTheDocument()
    press('New pod is ready')
    expect(screen.getAllByText('ready')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-probe-effects: readiness never restarts, liveness does', async () => {
    const { container } = render(<K8sProbeEffects />)
    expect(button('Liveness fails')).toHaveAttribute('aria-disabled', 'true')
    press('Startup succeeds', 'Readiness fails')
    expect(screen.getByText('no traffic to this pod')).toBeInTheDocument()
    expect(place('Pod price-model').getByText('0')).toBeInTheDocument()
    press('Readiness succeeds', 'Liveness fails')
    expect(place('Pod price-model').getByText('1')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-surge-math: one replica gets an extra pod first', async () => {
    const { container } = render(<K8sSurgeMath />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } })
    expect(screen.getByText(/at most 2 pods, and at least 1 is ready/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-drain-budget: the second eviction is refused until a pod is ready', async () => {
    const { container } = render(<K8sDrainBudget />)
    press('kubectl drain node-1', 'kubectl drain node-2')
    expect(screen.getByText('refuses: 429')).toBeInTheDocument()
    press('Replacement is ready', 'kubectl drain node-2')
    expect(place('node-2').getByText('empty, can be updated')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
