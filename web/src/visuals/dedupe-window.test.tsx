import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import { CopiesOrKeys, CountKinds, NumberRows, ProfileCheck } from './dedupe-views'
import DedupeWindow from './dedupe-window'
import { run, stateOf } from './kit/sim'
import { aggregates, profile, rowNumbers, stays } from './models/dedupe-views'
import {
  code,
  DEDUPE,
  kept,
  MACHINE,
  undecided,
  type DedupeEvent,
  type Method,
} from './models/dedupe-window'

const EVENTS: DedupeEvent[] = [
  ...(['window', 'dropDuplicates', 'distinct'] as Method[]).map(
    (method) => ({ type: 'method', method }) as const,
  ),
  ...(['partition', 'sort', 'number', 'filter', 'apply', 'tie', 'tiebreak'] as const).map(
    (type) => ({ type }),
  ),
]
const after = (...events: DedupeEvent[]) => stateOf(DEDUPE, run(DEDUPE, events))
const statuses = (...events: DedupeEvent[]) => kept(after(...events)).map((r) => r.status)

describe('dedupe-window model', () => {
  test('each method keeps its own rows', () => {
    expect(statuses()).toEqual(['paid', 'new'])
    expect(statuses({ type: 'method', method: 'distinct' })).toEqual(['new', 'paid', 'new'])
    expect(statuses({ type: 'method', method: 'dropDuplicates' })).toEqual(['new', 'new'])
  })

  test('a tie changes between runs until a tiebreaker is added', () => {
    const tied = after({ type: 'tie' })
    expect(undecided(tied)).toBe(true)
    expect(kept(tied)[0]?.status).not.toBe(kept({ ...tied, run: 2 })[0]?.status)
    const fixed = after({ type: 'tie' }, { type: 'tiebreak' })
    for (const run of [1, 2]) expect(kept({ ...fixed, run })[0]?.status).toBe('refunded')
  })

  test('the window and dropDuplicates always keep one row per order', () => {
    for (const s of reachable(DEDUPE, EVENTS)) {
      if (s.method !== 'distinct') expect(kept(s).map((r) => r.order)).toEqual(['o1', 'o2'])
      for (const line of code(s).lines) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('Forward asks once and ends', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.stage).toBe('done')
  })

  test('small views compute', () => {
    expect(stays('distinct')).toEqual([true, false, true, true])
    expect(stays('dropDuplicates')).toEqual([true, false, false, true])
    expect(rowNumbers('DESC')).toEqual([3, 2, 1, 2, 1])
    expect(aggregates(2)).toMatchObject({ count: 5, distinct: 2 })
    expect(profile([-40, 12, 18, 25, 30])).toMatchObject({ min: -40, quarter: 12, max: 30 })
  })
})

describe('dedupe-window visual', () => {
  test('number, filter, meet a tie', async () => {
    const user = userEvent.setup()
    const { container } = render(<DedupeWindow />)
    await user.click(button('Forward'))
    await user.click(radio('o1 09:05 paid'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    expect(readout('rows kept')).toBe('2')
    expect(readout('status kept for o1')).toBe('paid')
    await user.click(button('A refund arrives at 09:05'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    const first = readout('status kept for o1')
    await user.click(button('Run it again'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(readout('status kept for o1')).not.toBe(first)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const user = userEvent.setup()
    for (const View of [CopiesOrKeys, NumberRows, CountKinds, ProfileCheck]) {
      const view = render(<View />)
      expect(await seriousViolations(view.container)).toEqual([])
      view.unmount()
    }
    render(<ProfileCheck />)
    expect(screen.getByText('-40')).toBeInTheDocument()
    await user.click(button('Keep only amount > 0'))
    expect(screen.queryByText('-40')).not.toBeInTheDocument()
  })
})
