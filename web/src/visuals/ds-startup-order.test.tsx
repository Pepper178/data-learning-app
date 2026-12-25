import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsStartupOrder, {
  DsIdempotentJob,
  DsLeaderLease,
  DsReadyProbe,
  DsRetryHerd,
  DsWaveBackoff,
} from './ds-startup-order'
import { run, stateOf } from './kit/sim'
import { CAPACITY, herd, LEASE, LEASE_S, TRIES } from './models/ds-coordination-views'
import { code, machine, SERVICES, type Setup, type StartEvent } from './models/ds-startup-order'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = StartEvent | PredictEvent
const SETUPS: Setup[] = (['service_started', 'service_healthy'] as const).flatMap((condition) => [
  { condition, idempotent: true },
  { condition, idempotent: false },
])
const UP: Event = { type: 'up' }
const TICK: Event = { type: 'tick' }
const CRASH: Event = { type: 'crash' }
const DOWN: Event = { type: 'down' }
const SKIP: Event = { type: 'predict', value: null }

/** Runs until nothing is due, after these events. */
function settled(setup: Setup, ...events: Event[]) {
  const m = machine(setup)
  let state = stateOf(m, run(m, events))
  for (;;) {
    const out = m.step(state, TICK)
    if (!out) return state.s
    state = out.state
  }
}
const HEALTHY: Setup = { condition: 'service_healthy', idempotent: true }
const RACE: Setup = { condition: 'service_started', idempotent: true }

describe('ds-startup-order model', () => {
  test('started races the health check; healthy waits for it', () => {
    const race = settled(RACE, UP)
    expect([race.command, race.error]).toEqual(['exit 1', 'connection refused'])
    expect(race.all['airflow-scheduler'].status).toBe('never')
    const good = settled(HEALTHY, UP)
    expect([good.command, good.t]).toEqual(['exit 0', 44])
  })

  test('a second run hides the race, and shows a job that is not idempotent', () => {
    const m = machine(RACE)
    const second = (setup: Setup) => {
      const first = settled(setup, UP)
      let state = { s: first, question: null }
      state = machine(setup).step(state, UP)?.state as typeof state
      for (;;) {
        const out = machine(setup).step(state, TICK)
        if (!out) return state.s
        state = out.state as typeof state
      }
    }
    expect(second(RACE).command).toBe('exit 0')
    const bad = second({ ...HEALTHY, idempotent: false })
    expect([bad.command, bad.error]).toEqual(['exit 1', 'catalog warehouse already exists'])
    expect(bad.all['airflow-scheduler'].status).toBe('up')
    expect(m.next(m.initial)).toEqual(UP)
  })

  test('make down keeps the catalog', () => {
    const m = machine(HEALTHY)
    const s = settled(HEALTHY, UP)
    expect(m.step({ s, question: null }, DOWN)?.state.s).toMatchObject({
      catalog: true,
      command: 'none',
    })
  })

  test.each(SETUPS)('holds in every reachable state: %o', (setup) => {
    const m = machine(setup)
    for (const state of reachable(m, [UP, TICK, CRASH, DOWN], 60_000)) {
      const { s, question } = state
      if (s.command === 'exit 0') expect(s.all['airflow-scheduler'].status).toBe('up')
      if (s.command !== 'running')
        expect(SERVICES.some((x) => s.all[x].status === 'waiting')).toBe(false)
      if (question?.revealed)
        expect(['done', 'failed', 'absent', 'waiting', 'busy', 'never']).toContain(
          s.all['polaris-init'].status,
        )
      // What the question promises is what the job does.
      if (question && !question.revealed) {
        let now = state
        while (now.s.all['polaris-init'].status === 'busy') {
          const out = m.step(now, TICK)
          if (!out) break
          now = out.state
        }
        expect(question.answer).toBe(
          now.s.error === null
            ? 'exit 0'
            : now.s.error === 'connection refused'
              ? 'exit 1: connection refused'
              : 'exit 1: already exists',
        )
      }
      toEnd(m, state, SKIP)
    }
    for (const line of code(setup)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))

test('ds-startup-order: the guided run fails on the race, then works by hand', () => {
  render(<DsStartupOrder />)
  for (let i = 0; i < 5; i++) click('Forward')
  pick('exit 1: connection refused')
  click('Lock in')
  click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
  expect(screen.getAllByText('not started')).toHaveLength(2)
  for (let i = 0; i < 9; i++) click('Forward')
  expect(screen.getByText('running')).toBeInTheDocument()
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  click('Polaris crashes')
  expect(document.querySelector('[aria-live]')).toHaveTextContent('orders make up only')
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-ready-probe', DsReadyProbe],
    ['ds-wave-backoff', DsWaveBackoff],
    ['ds-idempotent-job', DsIdempotentJob],
    ['ds-retry-herd', DsRetryHerd],
    ['ds-leader-lease', DsLeaderLease],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('probe: healthy at 30 s, or unhealthy after six failures', () => {
    render(<DsReadyProbe />)
    const wait = (n: number) => {
      for (let i = 0; i < n; i++) click('Wait for the next probe')
    }
    wait(3)
    expect(region('starrocks-fe').getByText('healthy')).toBeInTheDocument()
    click('Reset')
    click('Use a slow start')
    wait(6)
    expect(region('starrocks-fe').getByText('unhealthy')).toBeInTheDocument()
  })

  test('Argo CD waits 30 s, 1, 2, 4 and then 5 minutes, ten times', () => {
    expect(TRIES).toHaveLength(11)
    expect(TRIES.slice(0, 7)).toEqual([0, 0.5, 1.5, 3.5, 7.5, 12.5, 17.5])
    render(<DsWaveBackoff />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: 40 } })
    expect(screen.getByText('gave up')).toBeInTheDocument()
  })

  test('job: without a check the new password never arrives', () => {
    render(<DsIdempotentJob />)
    click('Run starrocks-init')
    click('Change the password in .env')
    click('Run starrocks-init')
    expect(region('StarRocks').getByText('not what .env says')).toBeInTheDocument()
    click('Check first')
    click('Run starrocks-init')
    expect(region('StarRocks').queryByText('not what .env says')).toBeNull()
  })

  test('herd: only jitter keeps the calls within what Polaris can take', () => {
    expect(herd('fixed').peak).toBe(40)
    expect(herd('backoff').peak).toBeGreaterThan(CAPACITY)
    expect(herd('jitter').peak).toBeLessThanOrEqual(CAPACITY)
    expect(herd('jitter').lastServed).toBeLessThan(herd('fixed').lastServed)
  })

  test('lease: B leads only after the lease ran out, and a woken leader steps down', () => {
    for (const s of reachable(LEASE, [{ type: 'time' as const }, { type: 'pause' as const }])) {
      if (s.holder === 'A') expect(s.t - s.renewed).toBeLessThan(LEASE_S)
      if (s.holder === 'A') expect(s.believes).toBe(true)
    }
    render(<DsLeaderLease />)
    click('Freeze A')
    for (let i = 0; i < 3; i++) click('5 seconds pass')
    click('A wakes up')
    expect(screen.getAllByText('acts as leader')).toHaveLength(2)
    click('5 seconds pass')
    expect(screen.getAllByText('acts as leader')).toHaveLength(1)
  })
})

test('a former leader that wakes up does not hold the lease', () => {
  const time = { type: 'time' as const }
  const pause = { type: 'pause' as const }
  // B takes over, A learns it, then A freezes and wakes once more.
  const history = run(LEASE, [pause, time, time, time, pause, time, pause, pause])
  expect(history.at(-1)?.state).toMatchObject({ holder: 'B', believes: false })
  expect(history.at(-1)?.note).not.toMatch(/still holds the lease/)
})
