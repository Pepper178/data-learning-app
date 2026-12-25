import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import CopyIntoLedger, { EmptyTable, FormatOptions, RepairFile, RunTwice } from './copy-into-ledger'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, send, stateOf } from './kit/sim'
import { badLoads, code, MACHINE, type CopyEvent, type Kind } from './models/copy-into-ledger'
import { readCsv } from './models/copy-into-views'

const after = (...events: CopyEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const copy = (kind: Kind = 'normal'): CopyEvent => ({ type: 'run', kind })
const EVENTS: readonly CopyEvent[] = [
  copy(),
  copy('force'),
  copy('files'),
  copy('crash'),
  { type: 'land' },
  { type: 'fix' },
  { type: 'rename' },
  { type: 'delete' },
]

describe('copy-into-ledger model', () => {
  test('a run that dies loads nothing, and the next run loads everything once', () => {
    const s = after(copy('crash'))
    expect(s.table).toEqual([])
    expect(s.ledger).toEqual([])
    expect(after(copy('crash'), copy()).table).toHaveLength(2)
  })

  test('a fixed file counts as new only under a new name', () => {
    const loaded = (e: CopyEvent) => after(copy(), e, copy()).last?.loaded
    expect(loaded({ type: 'fix' })).toEqual([])
    expect(loaded({ type: 'rename' })).toEqual(['a-fixed.csv'])
  })

  test('without force no name is ever loaded twice, and a second run adds nothing', () => {
    const seen = new Set<string>()
    const visit = (events: CopyEvent[]) => {
      const history = run(MACHINE, events)
      const { s } = stateOf(MACHINE, history)
      const key = JSON.stringify(s)
      if (seen.has(key)) return
      seen.add(key)
      playThrough(MACHINE, history)
      const once = after(...events, copy())
      expect(after(...events, copy(), copy()).table).toEqual(once.table)
      if (!events.some((e) => e.type === 'run' && (e.kind === 'force' || e.kind === 'files'))) {
        const names = s.table.map((l) => l.file)
        expect(new Set(names).size).toBe(names.length)
      }
      for (const kind of [null, ...EVENTS])
        for (const line of code(kind, s)) expect(line.length).toBeLessThanOrEqual(34)
      if (events.length < 4)
        for (const e of EVENTS) if (send(MACHINE, history, e) !== history) visit([...events, e])
    }
    visit([])
    expect(seen.size).toBeGreaterThan(50)
  })

  test('the notes say what the run found', () => {
    const note = (...events: CopyEvent[]) => run(MACHINE, events).at(-1)?.note
    const fix: CopyEvent = { type: 'fix' }
    expect(note(copy('force'))).not.toMatch(/again|already/)
    expect(note(copy(), copy('force'))).toMatch(/200 rows beside/)
    expect(note(fix, copy('files'))).not.toMatch(/although/)
    expect(note(copy(), fix, copy('files'))).toMatch(/although/)
    expect(note(copy(), fix, copy())).toMatch(/only its name counts/)
    expect(note(fix, copy(), copy())).not.toMatch(/only its name counts/)
    expect(note(fix, copy('files'), copy())).toMatch(/1 known file is skipped/)
  })

  test('the statement fills the column that the DELETE uses', () => {
    expect(code(null, after(copy())).join(' ')).toMatch(/_metadata\.file_name\s+AS _source_file/)
  })

  test('Forward asks once and ends with the table repaired', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(badLoads(s)).toEqual([])
    expect(s.table).toHaveLength(3)
  })

  test('the reader needs both options', () => {
    expect(readCsv(true, true)).toEqual({
      head: ['payment_id', 'amount'],
      rows: [
        ['501', '40.00'],
        ['502', '12.50'],
      ],
    })
    expect(readCsv(false, false).head).toEqual(['_c0'])
  })
})

describe('copy-into-ledger visual', () => {
  test('the fixed file is skipped, then loaded once', async () => {
    const user = userEvent.setup()
    const { container } = render(<CopyIntoLedger />)
    for (let i = 0; i < 5; i++) await user.click(button('Forward'))
    expect(readout('wrong or doubled rows')).toBe('100')
    await user.click(radio('It replaces the old rows'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('Result: It skips a.csv')
    expect(place('Folder raw/payments').getAllByText('skipped')).toHaveLength(3)
    await user.click(button('With force'))
    expect(readout('rows in payments')).toBe('600')
    expect(readout('wrong or doubled rows')).toBe('300')
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('COPY INTO loads the file of the night, INSERT INTO every file again', async () => {
    const user = userEvent.setup()
    const { container } = render(<RunTwice />)
    await user.click(button('Next night: 1 file lands, both run'))
    expect(place('Loaded by COPY INTO').getByText('400 rows')).toBeInTheDocument()
    expect(place('Loaded by INSERT INTO').getByText('700 rows')).toBeInTheDocument()
    expect(screen.getByText(/loads only 4\.csv/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('format options shape the columns', async () => {
    const user = userEvent.setup()
    const { container } = render(<FormatOptions />)
    await user.click(button("'header' = 'true'"))
    await user.click(button("'delimiter' = ';'"))
    expect(screen.getByRole('columnheader', { name: 'amount' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the columns come from the files', async () => {
    const user = userEvent.setup()
    const { container } = render(<EmptyTable />)
    expect(button('COPY INTO')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('CREATE TABLE, no columns'))
    await user.click(button('COPY INTO'))
    await user.click(button('Land a file with currency'))
    await user.click(button('COPY INTO'))
    expect(place('Table payments').getByText('currency')).toBeInTheDocument()
    expect(screen.getByText(/get NULL in the new column/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('force before DELETE does not repair', async () => {
    const user = userEvent.setup()
    const { container } = render(<RepairFile />)
    await user.click(button('COPY INTO, FILES + force'))
    expect(screen.getByText('beside another copy')).toBeInTheDocument()
    await user.click(button('DELETE rows of a.csv'))
    await user.click(button('COPY INTO, FILES + force'))
    expect(screen.getByText('right, once')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
