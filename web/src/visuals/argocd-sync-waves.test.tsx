import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import ArgocdSyncWaves, {
  ArgocdChildHealth,
  ArgocdHookPhases,
  ArgocdRetryBackoff,
  ArgocdRootApp,
  ArgocdWaveOrder,
} from './argocd-sync-waves'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { APPS, code, healthyCount, waves, type Event } from './models/argocd-sync-waves'
import {
  firstSuccess,
  HOOKS,
  inOrder,
  ROOT,
  TRIES,
  trino,
  type RootEvent,
  type RootState,
} from './models/argocd-wave-views'
import type { PredictEvent } from './models/predict-once'

const EVENTS: (Event | PredictEvent)[] = [
  { type: 'apply' },
  { type: 'migrate' },
  { type: 'ready' },
  { type: 'wait' },
  { type: 'unseal' },
  { type: 'predict', value: null },
]

describe('argocd-sync-waves model', () => {
  test.each([true, false])('check %s: Forward ends with every app healthy', (check) => {
    const { s, asked } = playThrough(waves(check))
    expect(healthyCount(s)).toBe(APPS.length)
    expect(asked).toBe(1)
    expect(s.failedMigrations).toBe(check ? 0 : 1)
  })

  test('with the check, a wave exists only when all earlier ones are healthy', () => {
    for (const { s, question } of reachable(waves(true), EVENTS)) {
      const status = APPS.map((a) => s.status[a.name])
      const first = status.findIndex((x) => x !== 'healthy')
      if (first >= 0) expect(status.slice(first + 1).every((x) => x === 'absent')).toBe(true)
      expect(s.failedMigrations).toBe(0)
      if (question) expect(question.answer).toBe('wave 5')
    }
  })

  test('nothing is healthy before what it needs, with or without the check', () => {
    for (const check of [true, false])
      for (const { s } of reachable(waves(check), EVENTS)) {
        if (s.sealed) expect(s.status.vault).not.toBe('healthy')
        for (const a of APPS)
          if (a.needs && s.status[a.name] === 'healthy') expect(s.status[a.needs]).toBe('healthy')
      }
  })

  test('without the check, the last wave exists while Vault is sealed', () => {
    const machine = waves(false)
    const s = stateOf(machine, run(machine, Array(6).fill({ type: 'apply' })))
    expect(s.question).toMatchObject({ answer: 'wave 60', revealed: true })
    for (const line of code(s.s)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('phase, then wave, then kind, then name', () => {
    const names = (wave: number) => inOrder(trino(wave)).map((i) => i.name)
    expect(names(0)).toEqual([
      'check-config',
      'trino-config',
      'trino',
      'trino-coordinator',
      'trino-worker',
    ])
    expect(names(-1)[1]).toBe('trino-worker')
    expect(names(1)[4]).toBe('trino-worker')
  })

  test('objects never outlive their Application, and the root settles', () => {
    const events: RootEvent[] = [{ type: 'git' }, { type: 'root' }, { type: 'child' }]
    for (const s of reachable<RootState, RootEvent>(ROOT, events))
      if (s.objects) expect(s.app).not.toBe('none')
  })

  test('self-heal runs no hooks', () => {
    const s = stateOf(HOOKS, run(HOOKS, [{ type: 'commit' }, { type: 'heal' }]))
    expect([s.pre, s.post]).toEqual([1, 1])
  })

  test('after a failed sync, self-heal does not start', () => {
    const failed = stateOf(HOOKS, run(HOOKS, [{ type: 'fail' }]))
    expect(HOOKS.step(failed, { type: 'heal' })).toBeNull()
    expect(HOOKS.step(failed, { type: 'commit' })).not.toBeNull()
  })

  test('the first wait is already duration × factor, and ten retries take 42 minutes', () => {
    expect(TRIES).toHaveLength(11)
    expect(TRIES.slice(0, 6)).toEqual([0, 60, 180, 420, 720, 1020])
    expect(TRIES.at(-1)).toBe(2520)
    expect(firstSuccess(0)).toEqual({ tries: 1, at: 0 })
    expect(firstSuccess(2521)).toBeNull()
  })
})

const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))

describe('argocd-sync-waves visuals', () => {
  test('a sealed Vault holds the root until a person unseals it', async () => {
    const { container } = render(<ArgocdSyncWaves />)
    for (let i = 0; i < 5; i++) press('Forward')
    fireEvent.click(radio('wave 60'))
    press('Lock in', 'Forward')
    expect(container.querySelector('.predict')).toHaveTextContent('Result: wave 5')
    expect(screen.getByText('waits for wave 5')).toBeVisible()
    expect(screen.getAllByText('not created')).toHaveLength(3)
    press('Unseal Vault')
    for (let i = 0; i < 7; i++) press('Forward')
    expect(readout('child apps healthy')).toBe('6 of 6')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    press('Health check for child apps')
    for (let i = 0; i < 3; i++) press('Forward')
    press('Skip')
    for (let i = 0; i < 4; i++) press('Forward')
    expect(readout('failed migrations')).toBe('at least 1')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('argocd-root-app', async () => {
    const { container } = render(<ArgocdRootApp />)
    expect(button('Root app syncs')).toHaveAttribute('aria-disabled', 'true')
    press('Delete redis.yaml', 'Root app syncs', 'Finalizer cleans up')
    expect(place('Their objects').queryByText(/redis/)).not.toBeInTheDocument()
    press('Add redis.yaml', 'Root app syncs', 'Child app syncs')
    expect(place('Their objects').getByText(/redis/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('argocd-wave-order', async () => {
    const { container } = render(<ArgocdWaveOrder />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '-1' } })
    expect(screen.getByText('2. Deployment trino-worker')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('argocd-child-health', async () => {
    const { container } = render(<ArgocdChildHealth />)
    expect(screen.getByText('starts at once')).toBeVisible()
    press('Health check in argocd-cm')
    expect(screen.getByText('waits')).toBeVisible()
    fireEvent.click(radio('Degraded'))
    expect(screen.getByText('does not start')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('argocd-hook-phases', async () => {
    const { container } = render(<ArgocdHookPhases />)
    press('New commit', 'Self-heal')
    expect(screen.getAllByText('skipped')).toHaveLength(2)
    expect(screen.getByText(/dq-migrate · runs so far: 1/)).toBeVisible()
    press('New commit, PreSync fails')
    expect(screen.getAllByText('not started')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('argocd-retry-backoff', async () => {
    const { container } = render(<ArgocdRetryBackoff />)
    expect(screen.getByText(/Try 4, after 7 min/)).toBeVisible()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '44' } })
    expect(screen.getByText(/All 10 retries are used/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })
})
