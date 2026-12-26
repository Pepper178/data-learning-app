import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { toEnd } from '../test/reachable'
import { run, send, stateOf } from './kit/sim'
import LinuxServiceRestart, {
  LinuxCronEnv,
  LinuxFlock,
  LinuxUnitOrder,
} from './linux-service-restart'
import {
  BURST,
  hitsLimit,
  INTERVAL,
  lockJob,
  restarts,
  resultOf,
  service,
  type Settings,
  type UnitEvent,
} from './models/linux-service-restart'

const ALL: Settings[] = (['no', 'on-failure', 'always'] as const).flatMap((policy) =>
  (['ok', 'error', 'term', 'kill'] as const).flatMap((ending) =>
    [0.1, 5].map((wait) => ({ policy, ending, wait })),
  ),
)

describe('model', () => {
  test('the restart table', () => {
    expect(restarts('on-failure', 'ok')).toBe(false)
    expect(restarts('on-failure', 'term')).toBe(false)
    expect(restarts('on-failure', 'kill')).toBe(true)
    expect(restarts('always', 'ok')).toBe(true)
    expect(restarts('no', 'kill')).toBe(false)
  })

  test('Forward ends, with the limit hit only for fast restarts', () => {
    for (const s of ALL) {
      const m = service(s)
      const end = toEnd(m, m.initial, { type: 'predict', value: null })
      expect(end.s.active === 'limit').toBe(hitsLimit(s))
      expect(end.question?.revealed).toBe(true)
    }
  })

  test('never more than the burst in one window, and reset-failed allows a start', () => {
    const events: UnitEvent[] = [{ type: 'start' }, { type: 'end' }, { type: 'restart' }]
    const m = service({ policy: 'always', ending: 'error', wait: 0.1 })
    let history = run(m, [])
    for (let i = 0; i < 40; i++) history = send(m, history, events[i % 3] as UnitEvent)
    expect(stateOf(m, history).s.inWindow).toBeLessThanOrEqual(BURST)
    history = send(m, history, { type: 'reset' })
    history = send(m, history, { type: 'start' })
    expect(stateOf(m, history).s.active).toBe('running')
  })

  test('the limit keeps the first result, and a later start by hand is accepted', () => {
    for (const [ending, expected] of [
      ['error', 'exit-code'],
      ['kill', 'signal'],
      ['ok', 'start-limit-hit'],
    ] as const) {
      const s: Settings = { policy: 'always', ending, wait: 0.1 }
      const m = service(s)
      const state = toEnd(m, m.initial, { type: 'predict', value: null })
      expect(state.s.active).toBe('limit')
      expect(resultOf(s, state.s)).toBe(expected)
      expect(m.step(state, { type: 'start' })?.state.s.active).toBe('limit')
      const later = m.step(state, { type: 'pass' })
      expect(later?.state.s.now).toBeCloseTo(state.s.now + INTERVAL)
      if (later) expect(m.step(later.state, { type: 'start' })?.state.s.active).toBe('running')
    }
  })

  test('only a lock file outlives a killed job', () => {
    for (const tool of ['touch', 'flock'] as const) {
      const m = lockJob(tool)
      const h = run(m, ['run', 'kill', 'run'] as const)
      expect(stateOf(m, h).running).toBe(tool === 'flock')
    }
  })
})

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('views', () => {
  test('fast restarts hit the start limit', async () => {
    const { container } = render(<LinuxServiceRestart />)
    press('Skip')
    for (let i = 0; i < 11; i++) press('Forward')
    expect(screen.getByText('refused')).toBeInTheDocument()
    expect(screen.getByText('exit-code')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const a = render(<LinuxUnitOrder />)
    expect(screen.queryByText('postgresql')).toBeNull()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxCronEnv />)
    fireEvent.click(screen.getByRole('radio', { name: 'source env.sh' }))
    expect(screen.getByText('source: not found')).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
    b.unmount()
    const c = render(<LinuxFlock />)
    expect(screen.getByText('no lock file')).toBeInTheDocument()
    press('Start job')
    press('kill -9')
    expect(screen.getByText('stuck')).toBeInTheDocument()
    expect(await seriousViolations(c.container)).toEqual([])
  })
})
