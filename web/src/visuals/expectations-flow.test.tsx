import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import { ConstraintCheck, ExpectAll, RulePerRow, WarnTrend } from './expectation-views'
import ExpectationsFlow from './expectations-flow'
import { run, stateOf } from './kit/sim'
import { addCheck, expectAll } from './models/expectation-views'
import {
  code,
  FLOW,
  MACHINE,
  staged,
  willAdd,
  type Action,
  type FlowEvent,
} from './models/expectations-flow'

const EVENTS: FlowEvent[] = [
  ...(['has_id', 'positive_amt'] as const).flatMap((rule) =>
    (['warn', 'drop', 'fail'] as Action[]).map(
      (action) => ({ type: 'action', rule, action }) as const,
    ),
  ),
  { type: 'check' },
  { type: 'commit' },
  { type: 'fix' },
]

describe('expectations-flow model', () => {
  test('a committed update adds what was promised; a failed one adds nothing', () => {
    for (const s of reachable(FLOW, EVENTS)) {
      if (s.status === 'committed') expect(staged(s)).toHaveLength(willAdd(s))
      if (s.status === 'failed') expect(willAdd(s)).toBe(0)
      for (const line of code(s.actions)) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('the default drops one row and keeps the negative one', () => {
    const s = stateOf(
      FLOW,
      run(FLOW, [...Array<FlowEvent>(6).fill({ type: 'check' }), { type: 'commit' }]),
    )
    expect(staged(s).map((r) => r.key)).toEqual(['p1', 'p2', 'p3', 'p5', 'p6'])
  })

  test('Forward asks once and ends', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.status).toBe('committed')
  })

  test('small views compute', () => {
    expect(expectAll(['has_id']).kept).toBe(3)
    expect(expectAll(['has_id', 'has_currency']).kept).toBe(2)
    expect(addCheck([1, 0]).added).toBe(false)
  })
})

describe('expectations-flow visual', () => {
  test('commit with a drop, then fail and roll back', async () => {
    const user = userEvent.setup()
    const { container } = render(<ExpectationsFlow />)
    await user.click(radio('5'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 7; i++) await user.click(button('Forward'))
    expect(readout('rows added')).toBe('5')
    expect(screen.getByText('dropped rows: 1')).toBeInTheDocument()
    await user.click(screen.getAllByRole('radio', { name: 'FAIL UPDATE' }).at(-1) as HTMLElement)
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(readout('update')).toBe('failed')
    expect(readout('rows added')).toBe('0')
    await user.click(button('Fix the source rows'))
    expect(
      screen.getByText(/This update starts over/, { selector: '.stepper__caption' }),
    ).toBeVisible()
    for (let i = 0; i < 7; i++) await user.click(button('Forward'))
    expect(readout('rows added')).toBe('6')
    // The docs promise counts for warn and drop rules only.
    expect(screen.getByText('has_id: 0 failed')).toBeInTheDocument()
    expect(screen.queryByText('positive_amt: 0 failed')).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    for (const View of [RulePerRow, ExpectAll, ConstraintCheck, WarnTrend]) {
      const view = render(<View />)
      expect(await seriousViolations(view.container)).toEqual([])
      view.unmount()
    }
  })
})
