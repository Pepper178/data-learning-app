import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import JobParamsTimeouts, {
  DynamicRefs,
  ParamsPushDown,
  TaskValuesFlow,
  TimeoutOrWarning,
} from './job-params-timeouts'
import {
  code,
  MACHINE,
  OVERRIDE,
  TIMEOUT,
  TODAY,
  type RunEvent,
  type Settings,
} from './models/job-params-timeouts'

const ALL: Settings[] = [true, false].flatMap((override) =>
  [true, false].flatMap((own) =>
    (['none', 'warn', 'both'] as const).flatMap((limits) =>
      ([40, 100, 300, 'hangs'] as const).map((work) => ({ override, own, limits, work })),
    ),
  ),
)
const EVENTS: RunEvent[] = [
  { type: 'resolve' },
  { type: 'push' },
  { type: 'wait' },
  { type: 'hang' },
  ...ALL.map((s) => ({ type: 'set' as const, ...s })),
]

describe('job-params-timeouts model', () => {
  test('only a timeout ends a task early, and every end is reachable', () => {
    for (const { s } of reachable(MACHINE, EVENTS)) {
      if (s.load === 'timed out') {
        expect(s.limits).toBe('both')
        expect(s.minute).toBe(TIMEOUT)
      }
      if (s.limits === 'none') expect(s.mail).toEqual([])
      if (s.limits === 'both') expect(s.stage).not.toBe('stuck')
      expect(s.mail.length).toBeLessThanOrEqual(2)
      for (const line of code(s)) expect(line.length).toBeLessThanOrEqual(34)
    }
    for (const settings of ALL) {
      const start = MACHINE.step(MACHINE.initial, { type: 'set', ...settings })
      const end = toEnd(MACHINE, start?.state ?? MACHINE.initial, { type: 'predict', value: null })
      expect(['done', 'stuck']).toContain(end.s.stage)
    }
  })

  test('the query can hang only while load runs', () => {
    expect(MACHINE.step(MACHINE.initial, { type: 'hang' })).toBeNull()
  })

  test('the job parameter wins, asked once', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.load).toBe('succeeded')
    expect(MACHINE.initial.question?.answer).toBe(TODAY)
    const other = MACHINE.step(MACHINE.initial, {
      type: 'set',
      override: true,
      own: true,
      limits: 'both',
      work: 100,
    })
    expect(other?.state.question?.answer).toBe(OVERRIDE)
  })
})

describe('job-params-timeouts visual and views', () => {
  test('a hung query is stopped by the timeout', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobParamsTimeouts />)
    await user.click(radio(TODAY))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent(`Result: ${TODAY}`)
    await user.click(button('The query hangs'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(place('Task load').getByText('Timed Out')).toBeInTheDocument()
    expect(readout('emails sent')).toBe('2')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <ParamsPushDown />
        <DynamicRefs />
        <TaskValuesFlow />
        <TimeoutOrWarning />
      </>,
    )
    await user.click(button('export sets currency=GBP'))
    expect(screen.getByText(/The job parameter wins: EUR/)).toBeInTheDocument()
    await user.click(button('Repair this run'))
    expect(screen.getByText('try = 2')).toBeInTheDocument()
    expect(screen.getByText('run = 5107')).toBeInTheDocument()
    await user.click(button('load_files sets the value'))
    await user.click(button('merge_new gets it'))
    expect(screen.getByText('max_id = 90214')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '40' } })
    expect(screen.getByText(/then a failure/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
