import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { CdcPath, Pushdown, ScdHistory, WhoDoesWhat } from './dbx-connect-views'
import { button, place, radio } from './dbx-test-kit'
import { run, stateOf, type History } from './kit/sim'
import {
  CDC,
  QUERIES,
  scd,
  TOTAL_ROWS,
  type CdcEvent,
  type CdcState,
} from './models/dbx-connect-views'

describe('Lakeflow Connect models', () => {
  test('the table is never ahead of the volume, nor the volume of the source', () => {
    const events: CdcEvent[] = [{ type: 'change' }, { type: 'run' }, { type: 'gateway' }]
    const visit = (history: History<CdcState, CdcEvent>, depth: number) => {
      const s = stateOf(CDC, history)
      expect(s.table).toBeLessThanOrEqual(s.staged)
      expect(s.staged).toBeLessThanOrEqual(s.source)
      if (s.gateway) expect(s.staged).toBe(s.source)
      if (depth === 0) return
      for (const event of events) {
        const outcome = CDC.step(s, event)
        if (outcome) visit([...history, { ...outcome, event }], depth - 1)
      }
    }
    visit([], 6)
  })

  test('history has one open version, and none after a delete', () => {
    const on = scd(true)
    const moved = stateOf(on, run(on, [{ type: 'move' }, { type: 'move' }]))
    expect(moved.rows.map((r) => r.until)).toEqual(['2026-04-02', '2026-09-15', null])
    const gone = stateOf(on, run(on, [{ type: 'move' }, { type: 'delete' }]))
    expect(gone.rows.every((r) => r.until !== null)).toBe(true)
    const off = scd(false)
    expect(stateOf(off, run(off, [{ type: 'move' }])).rows).toHaveLength(1)
    expect(stateOf(off, run(off, [{ type: 'delete' }])).rows).toHaveLength(0)
  })

  test('queries fit a phone and never return more rows than there are', () => {
    for (const q of Object.values(QUERIES)) {
      expect(q.rows).toBeLessThanOrEqual(TOTAL_ROWS)
      for (const line of q.yours) expect(line.length).toBeLessThanOrEqual(34)
    }
  })
})

describe('small views of the Learn steps', () => {
  test('own code means all chores', async () => {
    const user = userEvent.setup()
    const { container } = render(<WhoDoesWhat />)
    expect(place('Databricks does').getByText('try again after an error')).toBeInTheDocument()
    await user.click(radio('Python that calls an API'))
    expect(place('Databricks does').getByText('nothing from this list')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a change waits in the volume until the pipeline runs', async () => {
    const user = userEvent.setup()
    const { container } = render(<CdcPath />)
    await user.click(button('Change order 7'))
    expect(place('Streaming table').getByText('behind')).toBeInTheDocument()
    await user.click(button('Run the pipeline'))
    expect(place('Streaming table').getByText('order 7: paid')).toBeInTheDocument()
    await user.click(button('Stop the gateway'))
    await user.click(button('Change order 7'))
    expect(place('Staging volume').queryByText('packed')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('history keeps the old city', async () => {
    const user = userEvent.setup()
    const { container } = render(<ScdHistory />)
    await user.click(button('Customer 42 moves'))
    expect(screen.queryByRole('cell', { name: 'Hanoi' })).toBeNull()
    await user.click(radio('on (type 2)'))
    await user.click(button('Customer 42 moves'))
    expect(screen.getByRole('cell', { name: 'Hanoi' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'NULL' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a window function brings every row', async () => {
    const user = userEvent.setup()
    const { container } = render(<Pushdown />)
    await user.click(radio('Rank per customer'))
    expect(screen.getByText('2,000,000')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
