import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { send, stateOf, type History } from './kit/sim'
import {
  code,
  daysIn,
  NEW_DAYS,
  OLD_DAYS,
  prediction,
  shapeWrite,
  total,
  writeMachine,
  type WriteConfig,
  type WriteEvent,
  type WriteState,
} from './models/spark-small-files'
import SparkSmallFiles, {
  SparkFileGrid,
  SparkOverwriteMode,
  SparkPartitionColumns,
  SparkShapeWrite,
  SparkSmallFileCost,
} from './spark-small-files'

type Past = History<WriteState, WriteEvent>
const SKIP: WriteEvent = { type: 'predict', value: null }
const RETRY: WriteEvent = { type: 'retry' }
const ALL: WriteConfig[] = (['as-is', 'by-date', 'capped'] as const).flatMap((shape) =>
  (['static', 'dynamic'] as const).map((mode) => ({ shape, mode })),
)

function finish(c: WriteConfig, h: Past): WriteState {
  const m = writeMachine(c)
  for (;;) {
    const s = stateOf(m, h)
    const longer = send(m, h, m.next(s) ?? (s.phase === 'failed' ? RETRY : SKIP))
    if (longer === h) return s
    h = longer
  }
}

describe('spark-small-files model', () => {
  test('whole job: 12,000 small files, 30 of 3 GB, or 180 of 512 MB', () => {
    expect(total('as-is')).toMatchObject({ files: 12_000, tasks: 400 })
    expect(total('by-date')).toEqual({ files: 30, tasks: 30, mbPerFile: 3_072 })
    expect(total('capped')).toEqual({ files: 180, tasks: 30, mbPerFile: 512 })
  })

  test('static ends with the new days only, dynamic keeps the others', () => {
    for (const c of ALL) {
      const s = finish(c, [])
      expect(daysIn(s)).toHaveLength(c.mode === 'static' ? 3 : 5)
      expect(prediction(c, s).options).toContain(prediction(c, s).answer)
    }
  })

  test('failing at any moment: dynamic never loses a day; no staged file is ever visible', () => {
    for (const c of ALL) {
      const m = writeMachine(c)
      let h: Past = []
      for (;;) {
        const s = stateOf(m, h)
        const failed = send(m, h, { type: 'fail' })
        if (failed !== h) {
          const after = stateOf(m, failed)
          expect(after.table.some((f) => f.fresh)).toBe(false)
          expect(after.staged).toEqual([])
          if (c.mode === 'dynamic') expect(daysIn(after)).toEqual([...OLD_DAYS])
          // A second run always brings the new days.
          expect(daysIn(finish(c, failed))).toEqual(expect.arrayContaining([...NEW_DAYS]))
        }
        const longer = send(m, h, m.next(s) ?? SKIP)
        if (longer === h) break
        h = longer
      }
      expect(h.length).toBeGreaterThan(4)
    }
  })

  test('shaping keeps the bytes, and the code fits', () => {
    for (const how of ['none', 'date', 'salt', 'cap'] as const)
      expect(shapeWrite(how).reduce((n, t) => n + t.mb, 0)).toBe(6 * 1_024)
    for (const c of ALL)
      for (const line of code(c).lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

test('static: failing before the delete is not explained as an empty table', () => {
  const c: WriteConfig = { shape: 'as-is', mode: 'static' }
  const m = writeMachine(c)
  const shaped = send(m, [], { type: 'go' })
  const s = stateOf(m, send(m, send(m, shaped, SKIP), { type: 'fail' }))
  expect(daysIn(s)).toHaveLength(OLD_DAYS.length)
  expect(prediction(c, s).why).toMatch(/failed before the delete/)
})

describe('spark-small-files visual', () => {
  test('static: a failure after the delete leaves an empty table', async () => {
    const { container } = render(<SparkSmallFiles />)
    press('Forward')
    pick('All 5 days')
    press('Lock in', 'Forward')
    expect(place('event_date=12-28').getByText('deleted')).toBeInTheDocument()
    press('Forward', 'The job fails now')
    expect(readout('days in the table now')).toBe('0')
    expect(screen.getByRole('status')).toHaveTextContent('Result: None.')
    expect(await seriousViolations(container)).toEqual([])
    press('Run it again', 'Forward', 'Forward', 'Forward')
    expect(readout('days in the table now')).toBe('3')
  })

  test('dynamic: old days stay, 12 files are staged first', () => {
    render(<SparkSmallFiles />)
    pick('dynamic')
    press('Forward', 'Skip', 'Forward', 'Forward')
    expect(place('Temporary folder').getAllByText(/^part-/)).toHaveLength(12)
    press('Forward')
    expect(readout('days in the table now')).toBe('5')
    expect(place('event_date=12-28').getByText('old files')).toBeInTheDocument()
  })
})

describe('small views', () => {
  test('spark-file-grid', async () => {
    const { container } = render(<SparkFileGrid />)
    expect(screen.getByText('12 files')).toBeInTheDocument()
    pick('No partitionBy')
    expect(screen.getByText('4 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-small-file-cost', async () => {
    const { container } = render(<SparkSmallFileCost />)
    expect(place('Driver').getByText('lists 3,072 files')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(place('Driver').getByText('lists 3 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-shape-write', async () => {
    const { container } = render(<SparkShapeWrite />)
    pick('repartition(date)')
    expect(screen.getByText('slowest')).toBeInTheDocument()
    pick('repartition(date, salt)')
    expect(screen.getByText('6 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-overwrite-mode', async () => {
    const { container } = render(<SparkOverwriteMode />)
    press('static, the default')
    expect(screen.getAllByText('deleted')).toHaveLength(3)
    press('Back', 'dynamic')
    expect(screen.queryByText('deleted')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-partition-columns', async () => {
    const { container } = render(<SparkPartitionColumns />)
    pick('order_date')
    expect(screen.getByText(/730 folders/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
