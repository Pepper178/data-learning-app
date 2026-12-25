import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowDataIntervals, {
  AirflowBackfillBehavior,
  AirflowClockChange,
  AirflowRunInterval,
  AirflowScheduleGuess,
  AirflowTriggerInterval,
} from './airflow-data-intervals'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  BACKFILL,
  code,
  loaded,
  scheduleMachine,
  type ScheduleConfig,
  type ScheduleEvent,
  type ScheduleState,
  type Timetable,
} from './models/airflow-data-intervals'
import { backfillCommand, night, rendered, TEMPLATE } from './models/airflow-schedule-views'

const TIMETABLES: Timetable[] = ['cron', 'cron-interval', 'data-interval']
const CONFIGS: ScheduleConfig[] = TIMETABLES.flatMap((timetable) =>
  [false, true].map((catchup) => ({ timetable, catchup })),
)
const EVENTS = (['unpause', 'pause', 'day', 'work', 'backfill'] as const).map((type) => ({ type }))

function after(c: ScheduleConfig, ...types: ScheduleEvent['type'][]): ScheduleState {
  const machine = scheduleMachine(c)
  return types.reduce((state, type) => {
    const out = machine.step(state, { type })
    if (!out) throw new Error(`impossible: ${type}`)
    return out.state
  }, machine.initial).s
}
const planned = (s: ScheduleState) => s.runs.map((r) => r.planned)

describe('model', () => {
  test.each(CONFIGS)('$timetable, catchup $catchup: no reachable state breaks a rule', (c) => {
    for (const { s } of reachable(scheduleMachine(c), EVENTS)) {
      const starts = s.runs.map((r) => r.start)
      expect(new Set(starts).size).toBe(starts.length)
      for (const r of s.runs) {
        expect(r.created).toBeGreaterThanOrEqual(r.end)
        expect(r.end - r.start).toBe(c.timetable === 'cron' ? 0 : 1)
      }
      if (c.timetable === 'cron') expect(loaded(s)).toEqual([])
    }
  })

  test.each(CONFIGS)('$timetable, catchup $catchup: Forward finishes every run', (c) => {
    const machine = scheduleMachine(c)
    const end = toEnd(machine, machine.initial, { type: 'predict', value: null })
    expect(end.s.runs.every((r) => r.done)).toBe(true)
    expect(end.s.day).toBeGreaterThan(5)
  })

  // The same cases were run with the timetable classes of Airflow 3.4.1.
  test('unpausing on 4 December creates what Airflow creates', () => {
    const first = (timetable: Timetable, catchup: boolean) =>
      planned(after({ timetable, catchup }, 'unpause'))
    for (const t of TIMETABLES) expect(first(t, false)).toEqual([4])
    expect(first('cron', true)).toEqual([1, 2, 3, 4])
    expect(first('cron-interval', true)).toEqual([1, 2, 3, 4])
    expect(first('data-interval', true)).toEqual([2, 3, 4])
  })

  test('a pause leaves a gap only without catchup', () => {
    const events = ['unpause', 'work', 'pause', 'day', 'day', 'unpause', 'work'] as const
    expect(planned(after({ timetable: 'cron-interval', catchup: false }, ...events))).toEqual([
      4, 6,
    ])
    expect(planned(after({ timetable: 'cron-interval', catchup: true }, ...events))).toEqual([
      1, 2, 3, 4, 5, 6,
    ])
  })

  test('a backfill adds only dates without a run', () => {
    const s = after({ timetable: 'data-interval', catchup: false }, 'unpause', 'work', 'backfill')
    expect(s.runs.map((r) => [r.start, r.end])).toEqual([
      [3, 4],
      [1, 2],
      [2, 3],
    ])
  })

  test('one run is described as one', () => {
    const machine = scheduleMachine({ timetable: 'cron-interval', catchup: false })
    const on = machine.step(machine.initial, { type: 'unpause' })?.state ?? machine.initial
    expect(machine.step(on, { type: 'work' })?.note).toMatch(/^1 run succeeded\. It loaded only/)
  })

  test('a clock change gives exactly one run', () => {
    const run = (n: Parameters<typeof night>[0]) => night(n, 'Europe/Paris').filter((m) => m.runs)
    expect(run('normal')).toEqual([{ utc: '00:30', paris: '02:30', runs: true }])
    expect(run('spring')).toEqual([{ utc: '01:30', paris: '03:30', runs: true }])
    expect(run('autumn')).toEqual([{ utc: '01:30', paris: '02:30', runs: true }])
  })

  test('code fits 34 columns and timetable classes get their required timezone', () => {
    const lines = [...CONFIGS.flatMap(code), ...BACKFILL, ...TEMPLATE, ...rendered()]
    for (const line of [...lines, ...backfillCommand('completed')])
      expect(line.length).toBeLessThanOrEqual(34)
    for (const timetable of ['cron-interval', 'data-interval'] as const)
      expect(code({ timetable, catchup: false }).join()).toContain('timezone=')
  })
})

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))

test('a plain cron string loads nothing; an interval of a day loads one day', async () => {
  render(<AirflowDataIntervals />)
  await click('Unpause the DAG')
  await click('Forward')
  expect(screen.getByText(/Loaded 104 orders|Loaded 131 orders/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: 'Cron string' }))
  await click('Unpause the DAG')
  await click('Forward')
  expect(screen.getByText(/start = end/)).toHaveTextContent('Loaded 0 orders')
  expect(screen.getByText('nothing')).toBeInTheDocument()
})

test('the learner predicts, pauses and repairs the gap', async () => {
  render(<AirflowDataIntervals />)
  expect(screen.getByRole('button', { name: 'Forward' })).toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(screen.getByRole('radio', { name: '4 runs' }))
  await click('Lock in')
  await click('Forward')
  expect(screen.getByText(/You said: 4 runs/)).toBeInTheDocument()
  await click('Forward')
  await click('Backfill 1 to 4 Dec')
  await click('Forward')
  expect(screen.getByText('4 of 4 days')).toBeInTheDocument()
  await click('Pause the DAG')
  await click('A day passes')
  expect(screen.getByText('4 of 5 days')).toBeInTheDocument()
})

test('days before the first data interval are not counted as missing', async () => {
  render(<AirflowDataIntervals />)
  await userEvent.click(screen.getByRole('radio', { name: 'Data interval' }))
  await click('catchup')
  await click('Unpause the DAG')
  await click('Forward')
  expect(screen.getByText('3 of 3 days')).toBeInTheDocument()
})

describe('small views', () => {
  test('a late start sends the same query', async () => {
    const { container } = render(<AirflowRunInterval />)
    await userEvent.click(screen.getByRole('radio', { name: 'Again next month' }))
    expect(
      within(screen.getByRole('region', { name: 'Worker' })).getByText('started 9 Jan 15:20'),
    ).toBeInTheDocument()
    expect(screen.getByText(/'2026-12-05 10:00:00\+00:00'/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a longer interval moves the logical date back', async () => {
    render(<AirflowTriggerInterval />)
    await userEvent.click(screen.getByRole('radio', { name: '1 day' }))
    expect(screen.getAllByText('4 Dec 06:00')).toHaveLength(2)
  })

  test('02:30 comes twice in autumn and runs once', async () => {
    const { container } = render(<AirflowClockChange />)
    await userEvent.click(screen.getByRole('radio', { name: 'Autumn: clocks go back' }))
    expect(screen.getAllByRole('cell', { name: '02:30' })).toHaveLength(3)
    expect(screen.getAllByText('▶ starts')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('completed reruns all but the running date', async () => {
    render(<AirflowBackfillBehavior />)
    expect(screen.getAllByText('gets a new run')).toHaveLength(1)
    await userEvent.click(screen.getByRole('radio', { name: 'completed' }))
    expect(screen.getAllByText('gets a new run')).toHaveLength(1)
    expect(screen.getAllByText('is cleared, runs again')).toHaveLength(3)
  })

  test('cron is too early once the export is late', () => {
    render(<AirflowScheduleGuess />)
    expect(screen.queryByText('✕ too early')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } })
    expect(screen.getByText('✕ too early')).toBeInTheDocument()
  })
})
