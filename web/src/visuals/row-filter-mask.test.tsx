import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { code, evaluated, MACHINE, type FilterEvent, type Reader } from './models/row-filter-mask'
import RowFilterMask, { CardMask, OwnTickets, PerTableMask } from './row-filter-mask'

const all = (...first: FilterEvent[]) =>
  evaluated(playThrough(MACHINE, first.length ? run(MACHINE, first) : []).s)
const as = (reader: Reader): FilterEvent => ({ type: 'reader', reader })

describe('row-filter-mask model', () => {
  test('each reader gets their rows, and only admins real emails', () => {
    const kept = (reader?: Reader) =>
      (reader ? all(as(reader)) : all()).filter((r) => r.keep).map((r) => r.email)
    expect(kept()).toEqual(['***', '***'])
    expect(kept('us')).toEqual(['***'])
    expect(kept('sales')).toEqual([])
    expect(kept('admin')).toEqual(['kim@x.io', 'raj@x.io', 'eva@x.io', 'sam@x.io'])
  })

  test('without the filter or mask the functions do nothing', () => {
    const open = all({ type: 'filter' }, { type: 'mask' })
    expect(open.every((r) => r.keep && r.email !== '***')).toBe(true)
    expect(stateOf(MACHINE, run(MACHINE, [{ type: 'row' }, { type: 'mask' }])).s.done).toBe(0)
    for (const line of code(stateOf(MACHINE, []).s)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

test('the SQL shows a dropped filter and mask', () => {
  const { s } = stateOf(MACHINE, run(MACHINE, [{ type: 'filter' }, { type: 'mask' }]))
  const lines = code(s)
  expect(lines).toContain('  DROP ROW FILTER;')
  expect(lines).toContain('  email DROP MASK;')
  expect(lines.join()).not.toMatch(/SET (ROW|MASK)/)
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
})

describe('row-filter-mask visuals', () => {
  test('predict and run row by row', async () => {
    const user = userEvent.setup()
    const { container } = render(<RowFilterMask />)
    await user.click(radio('2'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(place('Result for eu_analysts').getAllByText(/\*\*\*/)).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const own = render(<OwnTickets />)
    await user.click(radio('bo@x.io'))
    expect(own.getByText(/bo@x.io gets 1 of 3/)).toBeInTheDocument()
    own.unmount()
    const card = render(<CardMask />)
    await user.click(radio('payments'))
    expect(card.getByText('4111 0000 1234')).toBeInTheDocument()
    card.unmount()
    const per = render(<PerTableMask />)
    await user.click(button('Create table leads'))
    expect(place('leads').getByText('not masked')).toBeInTheDocument()
    expect(await seriousViolations(per.container)).toEqual([])
  })
})
