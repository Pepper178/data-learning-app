import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import ModelFactTypes, {
  ModelFactless,
  ModelMilestoneLag,
  ModelSnapshotGap,
} from './model-fact-types'
import { CODE, factless, lag, machine, snapshotGap } from './models/model-fact-types'

const events = (['place', 'pay', 'ship', 'close', 'promote', 'retry'] as const).map((type) => ({
  type,
}))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('one pipeline row per order, two lamps per shipment, and every path ends', () => {
  for (const a of reachable(machine, events, 100000)) {
    const ids = a.s.orders.map((o) => o.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(a.s.stock).toBe(10 - 2 * a.s.orders.filter((o) => o.shipped !== null).length)
    const end = toEnd(machine, a, { type: 'predict', value: null })
    expect(machine.next(end)).toBeNull()
  }
})

test('code fits the panel', () => {
  const code = [
    ...CODE,
    ...snapshotGap('snapshot').code,
    ...lag('open').code,
    ...factless('factless').code,
  ]
  for (const line of code) expect(line.length).toBeLessThanOrEqual(34)
})

test('the simulation and the views render', async () => {
  const { container } = render(<ModelFactTypes />)
  click('Place an order')
  click('End the day')
  click('Retry the daily job')
  expect(screen.getByText('copy')).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  render(<ModelSnapshotGap />)
  render(<ModelMilestoneLag />)
  render(<ModelFactless />)
})
