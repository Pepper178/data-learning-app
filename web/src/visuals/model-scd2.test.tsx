import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelScd2, { ModelAsofBoundary, ModelScdMerge, ModelScdTypes } from './model-scd2'
import {
  boundary,
  byCity,
  CODE,
  machines,
  merge,
  overlaps,
  shown,
  sold,
  types,
  visible,
  type MergeEvent,
} from './models/model-scd2'

const events = (['sale', 'move', 'report', 'overlap', 'guard'] as const).map((type) => ({ type }))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('type 1 moves old sales, type 2 keeps them, and ranges without overlap add up', () => {
  for (const type of [1, 2] as const) {
    const all = reachable(machines[type], events)
    for (const a of all) {
      if (!overlaps(a.s)) expect(shown(a.s)).toBe(sold(a.s))
      if (a.s.guarded) expect(overlaps(a.s)).toBe(false)
      const end = toEnd(machines[type], a, { type: 'predict', value: null })
      expect(machines[type].next(end)).toBeNull()
    }
    const full = toEnd(machines[type], machines[type].initial, { type: 'predict', value: null })
    expect(Object.fromEntries(byCity(full.s))).toEqual(
      type === 1 ? { Paris: 150 } : { Lyon: 100, Paris: 50 },
    )
  }
})

test('with BEGIN there is always a current row', () => {
  const all: MergeEvent[] = (['mode', 'close', 'insert', 'crash'] as const).map((type) => ({
    type,
  }))
  for (const s of reachable(merge, all))
    if (s.tx) expect(visible(s).some((v) => v.to === 'infinity')).toBe(true)
  expect(boundary('half').tables[0]?.rows.filter((r) => r.state)).toHaveLength(1)
  expect(boundary('closed').tables[0]?.rows.filter((r) => r.state)).toHaveLength(2)
})

test('code fits the panel', () => {
  const code = [...CODE[1], ...CODE[2], ...types('3').code, ...boundary('closed').code]
  for (const line of code) expect(line.length).toBeLessThanOrEqual(34)
})

test('the simulation and the views render', async () => {
  const { container } = render(<ModelScd2 />)
  click('Load a sale')
  click('Customer moves')
  click('Insert an overlap')
  expect(screen.getAllByText('overlaps')).toHaveLength(3)
  expect(await seriousViolations(container)).toEqual([])
  fireEvent.click(screen.getByRole('radio', { name: 'Type 1' }))
  click('Load a sale')
  click('Customer moves')
  expect(screen.getByRole('cell', { name: /Paris/ })).toBeInTheDocument()
  render(<ModelScdTypes />)
  render(<ModelAsofBoundary />)
  render(<ModelScdMerge />)
  click('Close the old row')
  click('Crash')
  expect(screen.getByText('no current row')).toBeInTheDocument()
})
