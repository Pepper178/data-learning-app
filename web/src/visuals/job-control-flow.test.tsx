import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import JobControlFlow, {
  ForEachInputs,
  IfElseBranch,
  RepairRerunSet,
  RetryAttempts,
  RunIfEvaluator,
} from './job-control-flow'
import {
  code,
  MACHINE,
  REGIONS,
  RUN_IF,
  runIf,
  type FlowEvent,
  type RunIf,
  type Settings,
} from './models/job-control-flow'

const ALL: Settings[] = ([0, 2] as const).flatMap((retries) =>
  (['never', 'once', 'always'] as const).flatMap((fails) =>
    ([120, 0] as const).flatMap((rows) =>
      ([1, 2, 4] as const).flatMap((concurrency) =>
        (Object.keys(RUN_IF) as RunIf[]).map((condition) => ({
          retries,
          fails,
          rows,
          concurrency,
          condition,
        })),
      ),
    ),
  ),
)

describe('job-control-flow model', () => {
  test('retries and concurrency are limits that hold', () => {
    const events: FlowEvent[] = [{ type: 'next' }, { type: 'fail' }]
    for (const { s } of reachable(MACHINE, events)) {
      expect(s.attempts.length).toBeLessThanOrEqual(s.retries + 1)
      expect(s.running).toBeLessThanOrEqual(s.concurrency)
      expect(s.finished + s.running).toBeLessThanOrEqual(REGIONS.length)
    }
  })

  test('every setting reaches the end', () => {
    for (const settings of ALL) {
      const set = MACHINE.step(MACHINE.initial, { type: 'set', ...settings })
      const end = toEnd(MACHINE, set?.state ?? MACHINE.initial, { type: 'predict', value: null })
      expect(end.s.phase).toBe('done')
      expect(end.s.wrap).not.toBeNull()
      for (const line of code(settings)) expect(line.length).toBeLessThanOrEqual(34)
    }
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect([s.attempts.length, s.rounds, s.wrap]).toEqual([2, 2, 'runs'])
  })

  test('run if follows the documented rules', () => {
    expect(runIf('ALL_SUCCESS', ['succeeded', 'excluded'])).toBe('runs')
    expect(runIf('NONE_FAILED', ['failed', 'upstream failed'])).toBe('Upstream failed')
    expect(runIf('AT_LEAST_ONE_FAILED', ['succeeded', 'excluded'])).toBe('Excluded')
    expect(runIf('ALL_DONE', ['excluded', 'excluded'])).toBe('Excluded')
  })
})

describe('job-control-flow visual and views', () => {
  test('a failed load leaves the rest upstream failed', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobControlFlow />)
    await user.click(radio('none'))
    await user.click(button('Forward'))
    await user.click(button('The running attempt fails'))
    await user.click(button('Forward'))
    expect(place('per_region').getByText('upstream failed')).toBeInTheDocument()
    await user.click(radio('Upstream failed'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it')
    expect(readout('attempts of load')).toBe('1')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <RetryAttempts />
        <RunIfEvaluator />
        <IfElseBranch />
        <ForEachInputs />
        <RepairRerunSet />
      </>,
    )
    const [retries, bad] = screen.getAllByRole('slider') as [HTMLElement, HTMLElement]
    fireEvent.change(retries, { target: { value: '3' } })
    expect(screen.getByText(/the third attempt succeeds, and no more are made/)).toBeInTheDocument()
    await user.click(radio('At least one failed'))
    expect(screen.getByText('The condition holds, so publish runs.')).toBeInTheDocument()
    fireEvent.change(bad, { target: { value: '8' } })
    expect(screen.getByText('8 > 5 → true')).toBeInTheDocument()
    await user.click(radio('3'))
    expect(screen.getByRole('cell', { name: 'sku' })).toBeInTheDocument()
    await user.click(radio('load'))
    expect(screen.getByText(/runs 3 of them/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
