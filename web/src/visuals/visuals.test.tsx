import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import ParquetExplorer from './parquet-explorer'
import PgBtreeLookup from './pg-btree-lookup'
import PgMvccSnapshots from './pg-mvcc-snapshots'
import PgPageLayout from './pg-page-layout'
import PgPlanEstimates from './pg-plan-estimates'
import PgVacuumHorizon from './pg-vacuum-horizon'
import PgWalCheckpoint from './pg-wal-checkpoint'
import { registry } from './registry'
import SparkShuffle from './spark-shuffle'
import SparkSkewSim from './spark-skew-sim'

const real = [
  ['spark-shuffle', SparkShuffle],
  ['spark-skew-sim', SparkSkewSim],
  ['parquet-explorer', ParquetExplorer],
  ['pg-page-layout', PgPageLayout],
  ['pg-wal-checkpoint', PgWalCheckpoint],
  ['pg-mvcc-snapshots', PgMvccSnapshots],
  ['pg-vacuum-horizon', PgVacuumHorizon],
  ['pg-btree-lookup', PgBtreeLookup],
  ['pg-plan-estimates', PgPlanEstimates],
] as const

describe.each(real)('%s', (id, Component) => {
  test('is a named figure with its text alternative and no serious axe issues', async () => {
    const { container } = render(<Component />)
    const figure = screen.getByRole('figure', { name: registry[id].title })
    expect(figure).toHaveAccessibleDescription(registry[id].description)
    expect(await seriousViolations(container)).toEqual([])
  })
})

test('spark-shuffle steps from rows to totals', async () => {
  const user = userEvent.setup()
  render(<SparkShuffle />)
  expect(screen.getByText('rows in stage 1')).toBeInTheDocument()
  for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  const reduce0 = screen.getByRole('region', { name: 'Reduce task 0' })
  expect(within(reduce0).getByText('VN = 8')).toBeInTheDocument()
  expect(screen.getByText('final totals')).toBeInTheDocument()
})

test('spark-skew-sim: the AQE toggle splits task 0', async () => {
  const user = userEvent.setup()
  render(<SparkSkewSim />)
  expect(screen.getByText('12 min 0 s', { selector: '.readout__value' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'AQE skew join' }))
  expect(screen.getByText('Task 0d')).toBeInTheDocument()
  expect(screen.getByText('3 min 0 s', { selector: '.readout__value' })).toBeInTheDocument()
})

test('parquet-explorer: random order reads far more than sorted', async () => {
  const user = userEvent.setup()
  render(<ParquetExplorer />)
  for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
  const before = screen.getAllByText(/ (KB|MB)$/, { selector: '.readout__value' })[0]?.textContent
  await user.click(screen.getByRole('radio', { name: /random/i }))
  const after = screen.getAllByText(/ (KB|MB)$/, { selector: '.readout__value' })[0]?.textContent
  expect(after).not.toBe(before)
})

async function forward(user: ReturnType<typeof userEvent.setup>, times: number) {
  for (let i = 0; i < times; i++) await user.click(screen.getByRole('button', { name: 'Forward' }))
}

function readout(label: string): string | null | undefined {
  return screen.getByText(label, { selector: '.readout__label' }).previousElementSibling
    ?.textContent
}

test('pg-page-layout: an update leaves a dead tuple that vacuum turns into a redirect', async () => {
  const user = userEvent.setup()
  render(<PgPageLayout />)
  expect(readout('free on the page')).toBe('8,168 B')
  await forward(user, 2)
  expect(readout('dead tuples')).toBe('1')
  expect(readout('free on the page')).toBe('7,672 B')
  await forward(user, 2)
  expect(readout('dead tuples')).toBe('0')
  expect(screen.getByText('2 → 4')).toBeInTheDocument()
})

test('pg-wal-checkpoint: with synchronous_commit off the crash loses a commit', async () => {
  const user = userEvent.setup()
  render(<PgWalCheckpoint />)
  await forward(user, 6)
  expect(readout('committed changes lost')).toBe('0')
  await user.click(screen.getByRole('button', { name: 'synchronous_commit = off' }))
  expect(readout('committed changes lost')).toBe('1')
})

test('pg-mvcc-snapshots: Repeatable Read keeps the first snapshot and fails the update', async () => {
  const user = userEvent.setup()
  render(<PgMvccSnapshots />)
  await forward(user, 2)
  expect(readout("T1's last statement")).toBe('qty = 9')
  await user.click(screen.getByRole('radio', { name: 'Repeatable Read' }))
  expect(readout("T1's last statement")).toBe('qty = 10')
  await forward(user, 1)
  expect(readout("T1's last statement")).toBe('serialization error')
})

test('pg-vacuum-horizon: an idle transaction stops vacuum from removing anything', async () => {
  const user = userEvent.setup()
  render(<PgVacuumHorizon />)
  expect(readout('dead tuples vacuum must keep')).toBe('0')
  expect(readout('table size')).toBe('450 MB')
  await user.click(screen.getByRole('button', { name: 'Idle transaction open' }))
  expect(readout('dead tuples vacuum must keep')).toBe('3 M')
  expect(readout('table size')).toBe('750 MB')
})

test('pg-btree-lookup: INCLUDE turns 5 page reads into 4', async () => {
  const user = userEvent.setup()
  render(<PgBtreeLookup />)
  await forward(user, 5)
  expect(readout('heap pages read')).toBe('1')
  await user.click(screen.getByRole('button', { name: 'Index includes total' }))
  expect(readout('heap pages read')).toBe('0')
  expect(readout('plan node')).toBe('Index Only Scan')
})

test('pg-plan-estimates: fresh statistics switch the nested loop to a hash join', async () => {
  const user = userEvent.setup()
  render(<PgPlanEstimates />)
  expect(readout('join chosen')).toBe('Nested Loop')
  await user.click(screen.getByRole('radio', { name: 'After ANALYZE' }))
  expect(readout('join chosen')).toBe('Hash Join')
  expect(readout('runtime')).toBe('11 s')
})
