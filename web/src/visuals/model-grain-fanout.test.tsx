import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelGrainFanout, { ModelAdditivity, ModelGrainDeclare } from './model-grain-fanout'
import { CODE, grain, grainTables, machine, total, truth } from './models/model-grain-fanout'

const events = (['both', 'distinct', 'preagg', 'items', 'twin'] as const).map((type) => ({ type }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('one grain per join side gives the true total, and every path ends', () => {
  for (const a of reachable(machine, events)) {
    if (a.s.query === 'items' || a.s.query === 'preagg') expect(total(a.s)).toBe(truth(a.s))
    if (a.s.query === 'both') expect(total(a.s)).toBeGreaterThan(truth(a.s))
    expect(machine.next(toEnd(machine, a, { type: 'predict', value: null }))).toBeNull()
  }
  // DISTINCT is right by luck until two lines cost the same.
  expect(total({ query: 'distinct', twin: false })).toBe(150)
  expect(total({ query: 'distinct', twin: true })).toBe(150)
  expect(truth({ query: 'distinct', twin: true })).toBe(200)
  for (const code of Object.values(CODE))
    for (const line of code) expect(line.length).toBeLessThanOrEqual(34)
})

test('the tables above the sum are its input, and the line grain keeps the day', () => {
  expect(grainTables({ query: 'both', twin: false })[0]?.name).toContain('joined rows')
  expect(CODE.preagg.join(' ')).toContain('sum(items)')
  expect(grain('line').tables[0]?.cols).toContain('day')
  expect(grain('order').note).not.toContain('product')
})

test('the simulation and the views render', async () => {
  const { container } = render(<ModelGrainFanout />)
  click('Join payments too')
  expect(screen.getByText('250', { selector: '.readout__value' })).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  render(<ModelGrainDeclare />)
  render(<ModelAdditivity />)
  fireEvent.click(screen.getByRole('radio', { name: 'across days' }))
  expect(screen.getByRole('cell', { name: /16/ })).toBeInTheDocument()
})
