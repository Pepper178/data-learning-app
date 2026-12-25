import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import IcebergPruning, {
  HiddenFilter,
  PartitionTransforms,
  SortedRanges,
  SpecEvolution,
} from './iceberg-pruning'
import { run, send, stateOf } from './kit/sim'
import {
  allFiles,
  code,
  found,
  MACHINE,
  matches,
  QUERIES,
  toOpen,
  type PruneEvent,
  type QueryId,
} from './models/iceberg-pruning'
import { bucket, hashLong } from './models/iceberg-partition-views'

const after = (...events: PruneEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const IDS = Object.keys(QUERIES) as QueryId[]
const CHANGES: readonly PruneEvent[] = [
  { type: 'sort' },
  { type: 'hours' },
  { type: 'rewrite' },
  { type: 'write' },
]

describe('iceberg-pruning model', () => {
  test('sorting helps only after the day is written again', () => {
    const opened = (...events: PruneEvent[]) => toOpen(after(...events)).length
    expect(opened()).toBe(3)
    expect(opened({ type: 'sort' })).toBe(3)
    expect(opened({ type: 'sort' }, { type: 'rewrite' })).toBe(1)
  })

  // rewrite_data_files defaults to binpack, which joins files and does not sort them.
  test('a rewrite that sorts says that it needs the sort strategy', () => {
    const note = (...events: PruneEvent[]) => run(MACHINE, events).at(-1)?.note
    expect(note({ type: 'sort' }, { type: 'rewrite' })).toContain("strategy => 'sort'")
    expect(note({ type: 'hours' }, { type: 'rewrite' })).not.toContain('strategy')
  })

  test('an hour filter reads the whole daily partition, or one hourly file', () => {
    const hour: PruneEvent = { type: 'ask', query: 'hour' }
    expect(toOpen(after(hour))).toHaveLength(3)
    expect(toOpen(after({ type: 'hours' }, hour))).toHaveLength(3)
    expect(toOpen(after({ type: 'hours' }, { type: 'rewrite' }, hour))).toHaveLength(1)
  })

  test('a CAST prunes nothing', () => {
    const s = after({ type: 'write' }, { type: 'ask', query: 'cast' })
    expect(toOpen(s)).toHaveLength(allFiles(s))
    expect(found(s)).toBe(12)
  })

  // Whatever the layout: skipping a file never loses a row, and rewriting never changes a result.
  test('holds for every layout and query', () => {
    const seen = new Set<string>()
    const visit = (events: PruneEvent[]) => {
      for (const query of IDS) {
        const s = after(
          ...events,
          ...(query === 'day-user' ? [] : [{ type: 'ask', query } as const]),
        )
        const all = s.manifests.flatMap((m) => m.files.map((f) => matches(m, f, query)))
        expect(found(s)).toBe(all.reduce((a, b) => a + b, 0))
        for (const line of code(s, null).lines) expect(line.length).toBeLessThanOrEqual(34)
      }
      const history = run(MACHINE, events)
      seen.add(JSON.stringify(stateOf(MACHINE, history).s))
      if (events.length === 4) return
      for (const e of CHANGES) if (send(MACHINE, history, e) !== history) visit([...events, e])
    }
    visit([])
    expect(seen.size).toBeGreaterThan(10)
  })

  test('Forward asks once and ends with one file opened', () => {
    let history = run(MACHINE, [])
    let asked = 0
    for (let i = 0; i < 20; i++) {
      const state = stateOf(MACHINE, history)
      if (state.question && state.question.prediction === undefined) {
        asked += 1
        expect(state.question.options).toContain(state.question.answer)
        history = send(MACHINE, history, { type: 'predict', value: null })
      }
      const e = MACHINE.next(stateOf(MACHINE, history))
      if (!e) break
      history = send(MACHINE, history, e)
    }
    const { s } = stateOf(MACHINE, history)
    expect(asked).toBe(1)
    expect(MACHINE.next(stateOf(MACHINE, history))).toBeNull()
    expect(toOpen(s)).toHaveLength(1)
    expect(found(s)).toBe(1)
  })

  test('bucket uses the hash of the spec', () => {
    expect(hashLong(34)).toBe(2017239379)
    expect(bucket(16, 34)).toBe(3)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('iceberg-pruning visual', () => {
  test('all three files of the day are opened, two for nothing', async () => {
    const user = userEvent.setup()
    const { container } = render(<IcebergPruning />)
    await user.click(button('Forward'))
    expect(screen.getAllByText('never looked at')).toHaveLength(3)
    await user.click(screen.getByRole('radio', { name: '1 file' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('Result: 3 files')
    await user.click(button('Forward'))
    expect(screen.getAllByText('opened, no match')).toHaveLength(2)
    expect(readout('rows returned')).toBe('1')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('changing the query keeps the table', async () => {
    const user = userEvent.setup()
    render(<IcebergPruning />)
    await user.click(button('Partition by hours'))
    await user.click(button('Rewrite 5 Dec'))
    await user.click(screen.getByRole('radio', { name: 'One hour of 5 Dec' }))
    expect(screen.getByRole('region', { name: 'm-5b.avro' })).toHaveTextContent('partition 14h')
    await user.click(button('Forward'))
    await user.click(button('Skip'))
    await user.click(button('Forward'))
    expect(readout('files opened')).toBe('1 of 6')
    expect(screen.getAllByText('skipped by partition')).toHaveLength(2)
  })
})

describe('small views of the Learn steps', () => {
  test('transforms compute the partition from the row', async () => {
    const user = userEvent.setup()
    const { container } = render(<PartitionTransforms />)
    await user.click(screen.getByRole('radio', { name: 'hours(event_time)' }))
    expect(screen.getAllByRole('cell', { name: '2026-12-05-09' })).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a filter from noon still reads the whole day', async () => {
    const { container } = render(<HiddenFilter />)
    expect(screen.getAllByText('skipped')).toHaveLength(2)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '60' } })
    expect(screen.getByText('read, then filtered')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a new spec is for new days only', async () => {
    const user = userEvent.setup()
    const { container } = render(<SpecEvolution />)
    await user.click(button('REPLACE days WITH hours'))
    expect(screen.queryByText('3.3 GB')).not.toBeInTheDocument()
    await user.click(button('Write the next day'))
    const days = within(screen.getByRole('region', { name: /one hour of each day/ }))
    expect(days.getAllByText('80 GB')).toHaveLength(2)
    expect(days.getByText('3.3 GB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('sorting narrows the ranges', async () => {
    const user = userEvent.setup()
    const { container } = render(<SortedRanges />)
    expect(screen.getAllByText('must be opened')).toHaveLength(3)
    await user.click(button('WRITE ORDERED BY user_id'))
    expect(screen.getAllByText('must be opened')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })
})
