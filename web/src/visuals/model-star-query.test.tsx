import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelStarQuery, {
  ModelDateDim,
  ModelStarShapes,
  ModelSurrogateKey,
} from './model-star-query'
import { code, dates, keys, loaded, machine, reported, shape } from './models/model-star-query'

const events = (['load', 'query', 'unknown', 'delete'] as const).map((type) => ({ type }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('with an unknown member nothing is missing, and every path ends', () => {
  for (const a of reachable(machine, events)) {
    if (a.s.unknown) expect(reported(a.s)).toBe(loaded(a.s))
    expect(machine.next(toEnd(machine, a, { type: 'predict', value: null }))).toBeNull()
  }
})

test('code fits the panel', () => {
  const all = [
    ...code(true),
    ...code(false),
    ...keys('natural').code,
    ...dates('holiday').code,
    ...shape('snowflake').code,
  ]
  for (const line of all) expect(line.length).toBeLessThanOrEqual(34)
})

test('the simulation loses the NULL row, then keeps it', async () => {
  const { container } = render(<ModelStarQuery />)
  for (let i = 0; i < 3; i++) click('Load next line')
  click('Run the report')
  expect(screen.getByText('25', { selector: '.readout__value' })).toBeInTheDocument()
  click('Add unknown member')
  click('Run the report')
  expect(screen.getAllByRole('cell', { name: 'Unknown' })).toHaveLength(2)
  expect(await seriousViolations(container)).toEqual([])
  render(<ModelSurrogateKey />)
  render(<ModelDateDim />)
  render(<ModelStarShapes />)
})
