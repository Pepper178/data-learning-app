import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sCronjobConcurrency, {
  K8sIndexedJob,
  K8sJobHistory,
  K8sJobRetries,
  K8sStartingDeadline,
} from './k8s-cronjob-concurrency'
import { run, send, stateOf } from './kit/sim'
import {
  active,
  clock,
  cronjob,
  DEADLINE_MIN,
  manifest,
  mostAtOnce,
  SCHEDULES,
  slot,
  TO,
  type Event,
  type Policy,
  type Setup,
} from './models/k8s-cronjob-concurrency'
import {
  HISTORY,
  INDEXED,
  lateStart,
  RETRY,
  runningIndexes,
  type RetryEvent,
} from './models/k8s-job-views'
import type { PredictEvent } from './models/predict-once'

type Any = Event | PredictEvent
const SKIP: Any = { type: 'predict', value: null }

/** The end of the night, after these events. */
function night(setup: Setup, events: readonly Any[] = []) {
  const machine = cronjob(setup)
  let history = run(machine, events)
  for (let i = 0; i < 40; i++) {
    const longer = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
    if (longer === history) return stateOf(machine, history)
    history = longer
  }
  throw new Error('never ends')
}
const setup = (policy: Policy, slow = 160, deadline = false): Setup => ({ policy, slow, deadline })
const started = (s: Setup, events?: readonly Any[]) =>
  night(s, events).s.runs.map((r) => `${clock(r.schedule)}@${clock(r.start)}`)

describe('k8s-cronjob-concurrency model', () => {
  test('Allow starts every run on time, so two overlap', () => {
    const { s, question } = night(setup('Allow'))
    expect(s.runs.map((r) => r.start)).toEqual([...SCHEDULES])
    expect(mostAtOnce(s)).toBe(2)
    expect(question).toMatchObject({ revealed: true, answer: 'It starts a second run beside it' })
  })

  test('Forbid skips, then starts only the latest missed run, late', () => {
    expect(started(setup('Forbid'))).toEqual([
      '01:00@01:00',
      '03:00@03:40',
      '04:00@04:00',
      '05:00@05:00',
    ])
    expect(slot(night(setup('Forbid')).s, 120)).toBe('never started')
  })

  test('Forbid with a deadline does not start it late', () => {
    expect(started(setup('Forbid', 160, true))).toEqual([
      '01:00@01:00',
      '04:00@04:00',
      '05:00@05:00',
    ])
  })

  test('Replace stops the slow run and never overlaps', () => {
    const { s } = night(setup('Replace'))
    expect(s.runs[0]?.stopped).toBe(120)
    expect(s.runs).toHaveLength(SCHEDULES.length)
    expect(mostAtOnce(s)).toBe(1)
  })

  test('after an outage only the latest missed schedule starts', () => {
    const down: Any[] = [
      { type: 'controller', on: false },
      { type: 'tick' },
      { type: 'tick' },
      { type: 'tick' },
      { type: 'controller', on: true },
    ]
    expect(started(setup('Allow'), down)).toEqual(['03:00@03:15', '04:00@04:00', '05:00@05:00'])
    // 15 minutes late is more than the 10 that the deadline allows.
    expect(started(setup('Allow', 160, true), down)).toEqual(['04:00@04:00', '05:00@05:00'])
  })

  test('the time never runs past the axis, however often the controller stops', () => {
    const machine = cronjob(setup('Allow'))
    let history = run(machine, [])
    for (let i = 0; i < 40; i++) {
      history = send(machine, history, { type: 'controller', on: i % 4 === 1 })
      history = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
      expect(stateOf(machine, history).s.now).toBeLessThanOrEqual(TO)
    }
  })

  test('holds for every policy, duration and outage', () => {
    for (const policy of ['Allow', 'Forbid', 'Replace'] as const)
      for (let slow = 20; slow <= 220; slow += 20)
        for (const deadline of [false, true])
          for (let from = 0; from < 6; from++)
            for (let length = 0; length < 5; length++) {
              const machine = cronjob(setup(policy, slow, deadline))
              let history = run(machine, [])
              const push = (e: Any) => (history = send(machine, history, e))
              for (let i = 0; i < 40; i++) {
                if (i === from && length > 0) push({ type: 'controller', on: false })
                if (i === from + length) push({ type: 'controller', on: true })
                push(machine.next(stateOf(machine, history)) ?? SKIP)
                const { s } = stateOf(machine, history)
                if (policy !== 'Allow') expect(active(s).length).toBeLessThanOrEqual(1)
              }
              const { s } = stateOf(machine, history)
              const all = s.runs.map((r) => r.schedule)
              expect(new Set(all).size).toBe(all.length)
              expect(active(s)).toEqual([])
              for (const r of s.runs) {
                expect(r.start).toBeGreaterThanOrEqual(r.schedule)
                if (deadline) expect(r.start - r.schedule).toBeLessThanOrEqual(DEADLINE_MIN)
              }
            }
    for (const line of manifest(setup('Replace', 20, true)))
      expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('backoffLimit 3 means at most 4 pods', () => {
    const fail: RetryEvent = { type: 'fail' }
    const h = run(RETRY, [fail, fail, fail])
    expect(stateOf(RETRY, h).result).toBe('running')
    expect(stateOf(RETRY, send(RETRY, h, fail)).result).toBe('Failed')
  })

  test('an Indexed Job: at most two at once, and every index succeeds once', () => {
    let history = run(INDEXED, [])
    for (let i = 0; i < 20; i++) {
      history = send(INDEXED, history, { type: i % 3 === 1 ? 'crash' : 'finish' })
      expect(runningIndexes(stateOf(INDEXED, history)).length).toBeLessThanOrEqual(2)
    }
    expect(stateOf(INDEXED, history).slices.every((x) => x.done)).toBe(true)
  })

  test('an Indexed Job survives 6 crashes, the default backoffLimit, and the note says so', () => {
    let history = run(INDEXED, [])
    for (let i = 0; i < 9; i++) history = send(INDEXED, history, { type: 'crash' })
    expect(history).toHaveLength(6)
    expect(history.at(-1)?.note).toContain('backoffLimit')
  })

  test('Ho Chi Minh City is 7 hours ahead of UTC, and the deadline is inclusive', () => {
    expect(lateStart(0)).toEqual({ local: '02:00', utc: '19:00', starts: true })
    expect(lateStart(30).starts).toBe(true)
    expect(lateStart(35).starts).toBe(false)
  })

  test('the history keeps the newest 3 successes and 1 failure', () => {
    const events = (['failed', 'ok', 'ok', 'failed', 'ok', 'ok'] as const).map((type) => ({ type }))
    expect(stateOf(HISTORY, run(HISTORY, events)).jobs).toEqual(
      [
        { day: 7, ok: false },
        { day: 6, ok: true },
        { day: 8, ok: true },
        { day: 9, ok: true },
      ].toSorted((a, b) => a.day - b.day),
    )
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-cronjob-concurrency visuals', () => {
  test('Forbid leaves 02:00 out and starts 03:00 late', async () => {
    const { container } = render(<K8sCronjobConcurrency />)
    fireEvent.click(screen.getByRole('radio', { name: 'Forbid' }))
    press('Forward', 'Skip')
    for (let i = 0; i < 3; i++) press('Forward')
    const rows = within(screen.getByRole('list', { name: 'Runs by schedule' }))
    expect(rows.getByText('never started')).toBeInTheDocument()
    expect(rows.getByText(/started late at 03:40/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-job-retries: the fourth failure fails the Job', async () => {
    const { container } = render(<K8sJobRetries />)
    press('Fails', 'Fails', 'Fails', 'Fails')
    expect(screen.getByText('Job Failed')).toBeInTheDocument()
    expect(button('Succeeds')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-indexed-job: the retry keeps its index', async () => {
    const { container } = render(<K8sIndexedJob />)
    press('Crashes')
    expect(screen.getByText('pod 2 runs')).toBeInTheDocument()
    press('Finishes')
    expect(screen.getAllByText('done')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-starting-deadline: too late is never', async () => {
    const { container } = render(<K8sStartingDeadline />)
    expect(screen.getByText('the run starts')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '45' } })
    expect(screen.getByText('missed, never starts')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-job-history: the oldest of its kind goes', async () => {
    const { container } = render(<K8sJobHistory />)
    press('Fails', 'Succeeds')
    expect(place('Succeeded Jobs').queryByText(/night 1,/)).toBeNull()
    expect(place('Failed Jobs').getByText(/night 4,/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
