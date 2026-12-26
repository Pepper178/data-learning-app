import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { run } from './kit/sim'
import ModelFactTypes, {
  ModelFactless,
  ModelMilestoneLag,
  ModelSnapshotGap,
} from './model-fact-types'
import { CODE, factless, lag, lines, machine, snapshotGap } from './models/model-fact-types'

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

test('a retried job reads the inventory as it is now', () => {
  const job = (...types: (typeof events)[number]['type'][]) =>
    run(
      machine,
      types.map((type) => ({ type })),
    ).at(-1)
  const same = job('place', 'pay', 'close', 'retry')
  expect(same?.state.s.snapshots.map((x) => x.stock)).toEqual([10, 10])
  const later = job('place', 'pay', 'close', 'ship', 'retry')
  expect(later?.state.s.snapshots).toEqual([
    { day: 1, stock: 10 },
    { day: 1, stock: 8 },
  ])
  expect(later?.note).toContain('8')
})

test('placing an order runs both inserts that the note names', () => {
  const shown = lines('place').map((i) => CODE[i])
  expect(shown.join(' ')).toContain('fact_events')
  expect(shown.join(' ')).toContain('INSERT INTO fact_order_pipeline')
})

test('code fits the panel', () => {
  const code = [
    ...CODE,
    ...snapshotGap('snapshot').code,
    ...lag('ship').code,
    ...factless('courier').code,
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
