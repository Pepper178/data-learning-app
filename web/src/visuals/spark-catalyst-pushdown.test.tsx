import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import {
  BLOCKERS,
  code,
  EXPLAIN,
  FILES,
  planNodes,
  prediction,
  scan,
  type CatalystConfig,
} from './models/spark-catalyst-pushdown'
import SparkCatalystPushdown, {
  SparkPlanPhases,
  SparkPushdownBlockers,
  SparkPythonUdf,
  SparkReadExplain,
  SparkRowGroups,
} from './spark-catalyst-pushdown'

const FILTERS = ['partition', 'column', 'upper', 'udf'] as const
const ALL: CatalystConfig[] = FILTERS.flatMap((filter) =>
  (['mixed', 'sorted'] as const).map((layout) => ({ filter, layout })),
)

describe('spark-catalyst-pushdown model', () => {
  test('rows returned by the scan and by the query match a run on Spark 4.3.0', () => {
    const real = {
      partition: [600, 600],
      column: [1800, 600],
      upper: [1800, 1800],
      udf: [1800, 1800],
    }
    for (const c of ALL) {
      const s = scan(c)
      expect([c, s.rowsRead]).toEqual([c, real[c.filter][c.layout === 'mixed' ? 0 : 1]])
      expect(s.rowsOut).toBe(c.filter === 'partition' ? 600 : 450)
      expect(s.files).toBe(c.filter === 'partition' ? 1 : 3)
    }
  })

  test('both layouts hold the same rows', () => {
    const count = (layout: 'mixed' | 'sorted', country: string) =>
      FILES[layout].reduce((n, g) => n + (g.counts[country] ?? 0), 0)
    expect(['DE', 'JP', 'US', 'VN'].map((c) => count('mixed', c)).reduce((a, b) => a + b)).toBe(600)
    expect(count('mixed', 'VN')).toBe(count('sorted', 'VN'))
  })

  test('the filter ends next to the table, and a partition filter leaves no Filter node', () => {
    const ids = (f: (typeof FILTERS)[number], p: Parameters<typeof planNodes>[1]) =>
      planNodes(f, p).map((n) => n.id)
    expect(ids('column', 'analyzed')).toEqual(['project', 'filter', 'inner', 'relation'])
    expect(ids('column', 'optimized')).toEqual(['project', 'filter', 'relation'])
    expect(ids('partition', 'physical')).toEqual(['project', 'relation'])
    expect(ids('udf', 'physical')).toEqual(['project', 'filter', 'python', 'relation'])
  })

  test('the prediction is an option and all code fits', () => {
    for (const c of ALL) expect(prediction(c).options).toContain(prediction(c).answer)
    const lines = [
      ...FILTERS.flatMap(code),
      ...EXPLAIN,
      ...Object.values(BLOCKERS).flatMap((b) => b.code),
    ]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const caption = () => document.querySelector('.stepper__caption')

describe('spark-catalyst-pushdown visual', () => {
  test('a pushed filter skips row groups only in sorted files', async () => {
    const { container } = render(<SparkCatalystPushdown />)
    press('Forward', 'Forward', 'Forward')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    pick('3 of 9')
    press('Lock in', 'Forward')
    expect(readout('row groups read')).toBe('9 of 9')
    expect(screen.getByRole('status')).toHaveTextContent('You said: 3 of 9.')
    expect(await seriousViolations(container)).toEqual([])

    pick('Sorted by country')
    press('Forward', 'Forward', 'Forward', 'Skip', 'Forward')
    expect(readout('row groups read')).toBe('3 of 9')
    expect(place('order_date=2026-12-02').getAllByText('skipped')).toHaveLength(2)
  })

  test('a partition filter leaves two folders closed', () => {
    render(<SparkCatalystPushdown />)
    pick('order_date == "2026-12-01"')
    press('Forward', 'Forward', 'Forward', 'Skip', 'Forward')
    expect(screen.getAllByText('not opened')).toHaveLength(2)
  })
})

describe('small views', () => {
  test('spark-plan-phases', async () => {
    const { container } = render(<SparkPlanPhases />)
    press('Analyze', 'Optimize', 'Choose operators')
    expect(place('Driver').getByText('FileScan parquet orders')).toBeInTheDocument()
    expect(button('Choose operators')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-read-explain', async () => {
    const { container } = render(<SparkReadExplain />)
    pick('How many stages?')
    expect(caption()).toHaveTextContent('One Exchange')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-row-groups', async () => {
    const { container } = render(<SparkRowGroups />)
    expect(place('File sorted by country').getAllByText('skipped')).toHaveLength(2)
    pick('US')
    expect(place('File sorted by country').getAllByText('skipped')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-pushdown-blockers', async () => {
    const { container } = render(<SparkPushdownBlockers />)
    expect(screen.getByText('skips nothing')).toBeInTheDocument()
    pick('Raw column')
    expect(screen.getByText('can skip row groups')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-python-udf', async () => {
    const { container } = render(<SparkPythonUdf />)
    press('Send the batch', 'Run the function')
    expect(place('Python worker').getAllByText(/→ shop\.vn/)).toHaveLength(2)
    press('Send answers back')
    expect(place('Executor (Java)').getAllByText(/→/)).toHaveLength(4)
    expect(await seriousViolations(container)).toEqual([])
  })
})
