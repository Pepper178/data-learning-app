import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelNormalize, { ModelConstraintGuard, ModelFdCheck, ModelNfSteps } from './model-normalize'
import { cities, dependency, machine, normalCode, type NormalEvent } from './models/model-normalize'

const events = (['move', 'fix', 'split', 'delete', 'add'] as const).map((type) => ({ type }))
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

test('a split table never disagrees, and every path ends', () => {
  const all = reachable<typeof machine.initial, NormalEvent>(machine, events)
  for (const a of all) {
    if (a.s.split) expect(cities(a.s)).toHaveLength(1)
    for (const line of normalCode(a.s)) expect(line.length).toBeLessThanOrEqual(34)
    expect(machine.next(toEnd(machine, a, { type: 'predict', value: null }))).toBeNull()
  }
})

test('only city -> customer_id and nothing else is disproved by the rows', () => {
  expect(dependency('city').tables[1]?.rows).toHaveLength(0)
  expect(dependency('back').tables[1]?.rows.map((r) => r.cells[0])).toEqual(['Graz'])
  expect(dependency('order').tables[1]?.rows).toHaveLength(0)
})

test('the simulation shows the anomaly, and the views render', async () => {
  const { container } = render(<ModelNormalize />)
  click('Move Ana to Paris')
  expect(screen.getAllByText('disagrees')).toHaveLength(2)
  click('Split the table')
  expect(screen.getByText(/The split fails/, { selector: '.stepper__caption' })).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  render(<ModelConstraintGuard />)
  click('Total of -5')
  expect(screen.getByText(/orders_total_check/)).toBeInTheDocument()
  render(<ModelFdCheck />)
  render(<ModelNfSteps />)
})
