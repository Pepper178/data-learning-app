import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelLateArrivals, {
  ModelAddColumn,
  ModelConformed,
  ModelUpsertLoad,
} from './model-late-arrivals'
import { addColumn, code, machines, source, total, upsert } from './models/model-late-arrivals'

const events = (['next', 'current', 'rerun'] as const).map((type) => ({ type }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('with a key the facts always add up to the source, and every path ends', () => {
  for (const machine of [machines.keyed, machines.plain]) {
    for (const a of reachable(machine, events)) {
      if (a.s.keyed) expect(total(a.s)).toBe(source(a.s))
      expect(machine.next(toEnd(machine, a, { type: 'predict', value: null }))).toBeNull()
    }
  }
})

test('code fits the panel', () => {
  const all = [
    ...code(true),
    ...code(false),
    ...upsert('update').code,
    ...addColumn('volatile').code,
  ]
  for (const line of all) expect(line.length).toBeLessThanOrEqual(34)
})

test('the simulation and the views render', async () => {
  const { container } = render(<ModelLateArrivals />)
  click('Load next record')
  click('Load next record')
  expect(screen.getByText('inferred')).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  click('Unique sale_id')
  click('Load next record')
  click('Rerun the sales load')
  expect(screen.getByText('copy')).toBeInTheDocument()
  render(<ModelUpsertLoad />)
  render(<ModelConformed />)
  render(<ModelAddColumn />)
})
