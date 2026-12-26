import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { run } from './kit/sim'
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

test('without a key each rerun adds every loaded sale once, on its own date', () => {
  const load = (...types: (typeof events)[number]['type'][]) =>
    run(
      machines.plain,
      types.map((type) => ({ type })),
    ).at(-1)?.state.s
  const ids = load('next', 'next', 'rerun', 'next', 'next', 'next', 'rerun')?.facts.map((f) => f.id)
  expect(ids).toEqual(['S1', 'S2', 'S1', 'S2', 'S3', 'S1', 'S2', 'S3'])
  const s3 = load('next', 'next', 'next', 'next', 'current', 'rerun')?.facts.filter(
    (f) => f.id === 'S3',
  )
  // The first load took the current row; the rerun uses the dated join again.
  expect(s3?.map((f) => f.key)).toEqual([3, 1])
})

test('a key keeps a wrong row too', () => {
  const next = { type: 'next' } as const
  const last = run(machines.keyed, [next, next, next, next, { type: 'current' }, { type: 'rerun' }])
  expect(last.at(-1)?.note).toContain('S3 keeps the wrong city')
})

test('a NOT NULL column without a default is refused', () => {
  expect(addColumn('required').note).toContain('contains null values')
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
