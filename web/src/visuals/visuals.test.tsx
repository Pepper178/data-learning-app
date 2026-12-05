import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import ParquetExplorer from './parquet-explorer'
import { registry } from './registry'
import SparkShuffle from './spark-shuffle'
import SparkSkewSim from './spark-skew-sim'

const real = [
  ['spark-shuffle', SparkShuffle],
  ['spark-skew-sim', SparkSkewSim],
  ['parquet-explorer', ParquetExplorer],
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
