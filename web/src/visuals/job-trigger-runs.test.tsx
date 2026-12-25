import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { toEnd } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import JobTriggerRuns, {
  ContinuousRestarts,
  MinTimeBetween,
  QuartzFields,
  TableTriggerGrants,
} from './job-trigger-runs'
import { send, stateOf } from './kit/sim'
import {
  activeRun,
  code,
  emptyRuns,
  MACHINE,
  started,
  type Settings,
  type TriggerEvent,
} from './models/job-trigger-runs'
import { CRONS, spaced, UPLOADS } from './models/job-trigger-views'
import type { PredictEvent } from './models/predict-once'

const ALL: Settings[] = (['schedule', 'file', 'table', 'continuous'] as const).flatMap((trigger) =>
  (['files', 'commits'] as const).flatMap((source) =>
    ([10, 25] as const).flatMap((length) =>
      [true, false].flatMap((queue) =>
        ([0, 5] as const).map((quiet) => ({ trigger, source, length, queue, quiet })),
      ),
    ),
  ),
)

const after = (settings: Settings) =>
  MACHINE.step(MACHINE.initial, { type: 'set', ...settings })?.state ?? MACHINE.initial
const end = (settings: Settings) =>
  toEnd(MACHINE, after(settings), { type: 'predict', value: null }).s
const base: Settings = { trigger: 'file', source: 'files', length: 10, queue: true, quiet: 0 }

describe('job-trigger-runs model', () => {
  test('never two active runs; every setting reaches minute 60', () => {
    for (const settings of ALL) {
      let history = send(MACHINE, [], { type: 'set', ...settings } as TriggerEvent | PredictEvent)
      for (let i = 0; i < 60; i++) {
        history = send(MACHINE, history, { type: 'predict', value: null })
        history = send(MACHINE, history, { type: 'land' })
        history = send(MACHINE, history, { type: 'advance' })
        const { s } = stateOf(MACHINE, history)
        const running = s.runs.filter(
          (r) => r.start !== null && r.start <= s.t && r.start + s.length > s.t,
        )
        expect(running.length).toBeLessThanOrEqual(1)
        if (s.queue) expect(s.skipped).toEqual([])
      }
      expect(end(settings).t).toBe(60)
      for (const line of code(end(settings))) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('queue or skip, quiet time, the wrong source and the clock', () => {
    expect(started(end(base))).toHaveLength(4)
    expect(started(end({ ...base, quiet: 5 }))).toHaveLength(2)
    expect(end({ ...base, queue: false }).skipped).toEqual([4, 6])
    expect(started(end({ ...base, trigger: 'table' }))).toHaveLength(0)
    const clock = end({ ...base, trigger: 'schedule' })
    expect([started(clock).length, emptyRuns(clock)]).toEqual([4, 2])
    expect(activeRun(end({ ...base, trigger: 'continuous' }))).toBeDefined()
    expect(playThrough(MACHINE).asked).toBe(1)
  })

  test('the settings say whether the trigger is paused', () => {
    for (const trigger of ['schedule', 'file', 'table', 'continuous'] as const) {
      const on = after({ ...base, trigger, length: 25, quiet: 5 })
      const paused = MACHINE.step(on, { type: 'pause' })?.state.s
      expect(code(on.s)).toContain('  pause_status: UNPAUSED')
      expect(paused && code(paused)).toContain('  pause_status: PAUSED')
    }
  })

  test('the examples', () => {
    expect(spaced(UPLOADS, 1)).toEqual(UPLOADS)
    expect(spaced(UPLOADS, 5)).toEqual([0, 5, 10, 17])
    for (const c of Object.values(CRONS)) expect(c.fields).toHaveLength(6)
  })
})

describe('job-trigger-runs visual and views', () => {
  test('a skipped run, and a paused trigger', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobTriggerRuns />)
    await user.click(button('Queueing'))
    await user.click(radio('2 or 3'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(readout('runs skipped')).toBe('1')
    await user.click(button('Pause the trigger'))
    expect(screen.getByRole('button', { name: 'Unpause the trigger' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <QuartzFields />
        <MinTimeBetween />
        <TableTriggerGrants />
        <ContinuousRestarts />
      </>,
    )
    await user.click(radio('Fridays late'))
    expect(screen.getByRole('cell', { name: 'Fridays' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '20' } })
    expect(screen.getByText('start at 0, 20')).toBeInTheDocument()
    await user.click(button('GRANT SELECT'))
    expect(screen.getByText(/the trigger sees the commit/)).toBeInTheDocument()
    await user.click(button('The run ends'))
    expect(screen.getByText('run 2 is the only active run')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
