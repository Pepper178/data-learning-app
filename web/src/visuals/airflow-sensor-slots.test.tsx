import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowSensorSlots, {
  AirflowAssetEvents,
  AirflowPokeSlot,
  AirflowSlotRelease,
} from './airflow-sensor-slots'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  code,
  HOURS,
  JOBS,
  LANDS,
  nightMachine,
  SENSORS,
  SLOTS,
  TIMEOUT,
  type Mode,
  type NightEvent,
} from './models/airflow-sensor-slots'

const MODES: Mode[] = ['poke', 'reschedule', 'deferrable']
const EVENTS: NightEvent[] = (['hour', 'lose', 'stopTriggerer', 'startTriggerer'] as const).map(
  (type) => ({ type }),
)
const SKIP = { type: 'predict', value: null } as const

describe('model', () => {
  test.each(MODES)('%s: slots, sensors and files agree in every reachable state', (mode) => {
    for (const { s } of reachable(nightMachine(mode), EVENTS)) {
      expect(s.hours.length).toBeLessThanOrEqual(HOURS)
      const jobs = s.hours.flatMap((h) => h.slots).filter((x) => x === 'job')
      expect(jobs).toHaveLength(s.jobsDone)
      expect(s.jobsDone).toBeLessThanOrEqual(JOBS)
      for (const h of s.hours) {
        expect(h.slots).toHaveLength(SLOTS)
        if (mode !== 'poke') expect(h.slots.every((x) => x === 'job' || x === null)).toBe(true)
      }
      for (const n of SENSORS) {
        if (s.sensors[n] === 'success') expect(s.hours.length).toBeGreaterThan(LANDS[n])
        if (s.sensors[n] === 'failed') expect(s.hours.length).toBeGreaterThan(TIMEOUT)
      }
      if (s.lost) expect(s.sensors.C).not.toBe('success')
    }
  })

  test('jobs end three hours later when sensors poke', () => {
    const lastJobHour = (mode: Mode) => {
      const machine = nightMachine(mode)
      const { s } = toEnd(machine, machine.initial, SKIP)
      expect(Object.values(s.sensors)).toEqual(['success', 'success', 'success'])
      return s.hours.findLastIndex((h) => h.slots.includes('job')) + 1
    }
    expect(MODES.map(lastJobHour)).toEqual([6, 3, 3])
  })

  test('without a triggerer a deferred task never resumes; it times out', () => {
    const machine = nightMachine('deferrable')
    let state = machine.step(machine.initial, { type: 'hour' })?.state ?? machine.initial
    state = machine.step(state, { type: 'stopTriggerer' })?.state ?? state
    const { s } = toEnd(machine, state)
    expect(Object.values(s.sensors)).toEqual(['failed', 'failed', 'failed'])
    // Each one started to defer, and once more on a worker to fail.
    expect(s.starts).toBe(6)
  })

  test('jobs ran in the other slots only when sensors held some', () => {
    for (const mode of MODES) {
      const machine = nightMachine(mode)
      const note = machine.step(machine.initial, { type: 'hour' })?.note
      expect(note).toContain(mode === 'poke' ? '1 job ran in the other slot.' : '4 jobs ran.')
    }
  })

  test('code fits 34 columns', () => {
    for (const line of MODES.flatMap(code)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const click = async (...names: string[]) => {
  for (const name of names) await userEvent.click(screen.getByRole('button', { name }))
}
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

test('poke leaves one slot for jobs, deferrable all four', async () => {
  render(<AirflowSensorSlots />)
  await click('Skip', 'Forward')
  expect(screen.getByText('1 of 12')).toBeInTheDocument()
  expect(place('Worker').getAllByText('asleep')).toHaveLength(3)
  await pick('Deferrable')
  await pick('1 job')
  await click('Lock in', 'Forward')
  expect(screen.getByText(/You said: 1 job/)).toBeInTheDocument()
  expect(place('Triggerer').getAllByText('watching')).toHaveLength(3)
  expect(screen.getByText('4 of 12')).toBeInTheDocument()
})

test('a stopped triggerer misses the file, a new one finds it', async () => {
  const { container } = render(<AirflowSensorSlots />)
  await pick('Deferrable')
  await click('Skip', 'Forward', 'Stop the triggerer', 'Forward', 'Forward')
  expect(place('Metadata database').getAllByText('deferred')).toHaveLength(3)
  expect(place('Object storage').getByText('there')).toBeInTheDocument()
  await click('Start the triggerer', 'Forward')
  expect(place('Metadata database').getAllByText('deferred')).toHaveLength(2)
  expect(await seriousViolations(container)).toEqual([])
})

describe('small views', () => {
  test('a poking sensor frees its slot only after the check that finds the file', async () => {
    render(<AirflowPokeSlot />)
    await click('60 seconds pass', 'The file lands')
    expect(place('Worker').getByText(/asleep, held 1 min/)).toBeInTheDocument()
    await click('60 seconds pass')
    expect(place('Worker').getByText('free')).toBeInTheDocument()
  })

  test('reschedule starts the task again without a file, a trigger does not', async () => {
    render(<AirflowSlotRelease />)
    await click('Give the slot back', '5 minutes are over')
    expect(place('Metadata database').getByText('running')).toBeInTheDocument()
    await pick('deferrable=True')
    await click('The file lands')
    expect(screen.getByText(/The task still has to hand over its wait/)).toBeInTheDocument()
    await click('Reset', 'Defer the task')
    expect(screen.getByRole('button', { name: 'The trigger fires' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await click('The file lands', 'The trigger fires')
    expect(place('Metadata database').getByText('success')).toBeInTheDocument()
  })

  test('two events of one asset go into one run', async () => {
    const { container } = render(<AirflowAssetEvents />)
    await click('load_clicks succeeds', 'load_clicks succeeds', 'load_clicks fails')
    expect(screen.getByText('no run yet')).toBeInTheDocument()
    await click('load_refunds succeeds')
    expect(screen.getByText(/Run 1: 2 × clicks, 1 × refunds/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
