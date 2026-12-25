import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import DbxIngestionPatterns, {
  TriggerCost,
  TwoMemories,
  VolumePath,
  WorkGrowth,
} from './dbx-ingestion-patterns'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  doubled,
  MACHINES,
  type LoadEvent,
  type Pattern,
} from './models/dbx-ingestion-patterns'

const PATTERNS = Object.keys(MACHINES) as Pattern[]
const after = (p: Pattern, ...events: LoadEvent[]) =>
  stateOf(MACHINES[p], run(MACHINES[p], events)).s
const land: LoadEvent = { type: 'land' }
const go: LoadEvent = { type: 'run' }
const forget: LoadEvent = { type: 'forget' }

describe('dbx-ingestion-patterns model', () => {
  test('three days cost 14 reads or 6, for the same table', () => {
    const ends = PATTERNS.map((p) => playThrough(MACHINES[p]))
    expect(ends.map((e) => e.s.reads)).toEqual([14, 6, 6])
    expect(ends.map((e) => e.asked)).toEqual([1, 1, 1])
    for (const { s } of ends) expect(s.table).toEqual(s.files)
  })

  test('a lost checkpoint doubles the rows', () => {
    expect(doubled(after('incremental', land, go, forget, go))).toBe(3)
    expect(doubled(after('incremental', land, go, go))).toBe(0)
  })

  test('the note after a lost checkpoint counts copies that were there', () => {
    const events: LoadEvent[] = [land, go, forget, go, forget, go]
    const note = run(MACHINES.incremental, events).at(-1)?.note
    expect(note).toMatch(/3 of them were in it already/)
    expect(run(MACHINES.full, [land, land, land]).at(-1)?.note).toMatch(/1 file lands/)
  })

  test.each(PATTERNS)('%s: rows double only after a lost checkpoint', (p) => {
    const visit = (events: LoadEvent[]) => {
      const history = run(MACHINES[p], events)
      const { s } = stateOf(MACHINES[p], history)
      if (!events.some((e) => e.type === 'forget')) expect(doubled(s)).toBe(0)
      if (s.lastRead) expect(s.files.every((f) => s.table.includes(f))).toBe(true)
      if (events.length < 6)
        for (const e of [land, go, forget])
          if (send(MACHINES[p], history, e) !== history) visit([...events, e])
    }
    visit([])
    for (const line of code(p).lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('dbx-ingestion-patterns visual', () => {
  test('the full reload keeps nothing; the checkpoint can be lost', async () => {
    const user = userEvent.setup()
    const { container } = render(<DbxIngestionPatterns />)
    for (let i = 0; i < 5; i++) await user.click(button('Forward'))
    await user.click(radio('6 files'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it')
    expect(readout('files read in all runs')).toBe('14')
    expect(place('Kept between runs').getByText('nothing')).toBeInTheDocument()
    await user.click(radio('Incremental batch'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    await user.click(button('Delete the checkpoint'))
    await user.click(button('Run the job'))
    expect(readout('extra copies of files')).toBe('3')
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('the full reload grows with the days', async () => {
    const { container } = render(<WorkGrowth />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '90' } })
    expect(screen.getByText('3,600 files')).toBeInTheDocument()
    expect(screen.getByText('40 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a rebuilt table needs a new checkpoint', async () => {
    const user = userEvent.setup()
    const { container } = render(<TwoMemories />)
    await user.click(button('Drop and create the tables'))
    await user.click(button('Run both loads'))
    expect(place('COPY INTO').getByText('table: rows of 5 files')).toBeInTheDocument()
    expect(place('Auto Loader').getByText('table: rows of 0 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the trigger sets the hours', async () => {
    const user = userEvent.setup()
    const { container } = render(<TriggerCost />)
    expect(screen.getByText('2 h')).toBeInTheDocument()
    await user.click(radio('processingTime 1 minute'))
    expect(screen.getByText('24 h')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('an upload needs all three privileges', async () => {
    const user = userEvent.setup()
    const { container } = render(<VolumePath />)
    expect(screen.getByText(/USE CATALOG is missing/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'USE CATALOG' }))
    await user.click(screen.getByRole('checkbox', { name: 'USE SCHEMA' }))
    expect(screen.getByText(/The upload works/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
