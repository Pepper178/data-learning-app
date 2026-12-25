import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import DeltaLogVersions, {
  CatalogLevels,
  CommitFiles,
  TimestampVersion,
  UpdateFiles,
  VacuumWindow,
} from './delta-log-versions'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  latest,
  liveFiles,
  MACHINE,
  missing,
  plan,
  rowsIn,
  statusOf,
  type DeltaEvent,
} from './models/delta-log-versions'
import { commitJson, COMMITS } from './models/delta-log-views'

const after = (...events: DeltaEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const write: DeltaEvent = { type: 'write' }
const four = [write, write, write, write]
const EVENTS: readonly DeltaEvent[] = [
  write,
  { type: 'crash' },
  { type: 'checkpoint' },
  { type: 'read', version: 1 },
  { type: 'read', version: 'latest' },
  { type: 'restore' },
  { type: 'vacuum' },
]

describe('delta-log-versions model', () => {
  test('rows per version follow from the log', () => {
    const s = after(...four)
    expect(s.log.map((_, v) => rowsIn(liveFiles(s.log, v)))).toEqual([3000, 4000, 4000, 2500])
  })

  test('a checkpoint helps only versions at or after it', () => {
    const s = after(write, write, write, { type: 'checkpoint' }, write)
    expect(plan(s, 1)).toEqual({ checkpoint: null, replayed: [0, 1] })
    expect(plan(s, 3)).toEqual({ checkpoint: 2, replayed: [3] })
  })

  test('RESTORE adds a version with the files of version 1 and keeps the history', () => {
    const s = after(...four, { type: 'restore' })
    expect(latest(s)).toBe(4)
    const names = (v: number) =>
      liveFiles(s.log, v)
        .map((f) => f.name)
        .sort()
    expect(names(4)).toEqual(names(1))
  })

  test('a RESTORE before the DELETE does not claim one, and the DELETE can still follow', () => {
    const early: DeltaEvent[] = [write, write, write, { type: 'restore' }]
    expect(run(MACHINE, early).at(-1)?.note).not.toMatch(/DELETE/)
    const { s, question } = stateOf(MACHINE, run(MACHINE, [...early, { type: 'checkpoint' }]))
    expect(question).toBeNull()
    expect(latest(s)).toBe(3)
    const deleted = after(...early, write)
    expect(deleted.log.at(-1)?.op).toBe('DELETE')
    expect(code({ type: 'write' }, deleted).current).toEqual([4, 5])
    expect(rowsIn(liveFiles(deleted.log, 4))).toBe(2500)
  })

  test('RESTORE is possible only when it changes the live files', () => {
    const history = run(MACHINE, [...four, { type: 'restore' }])
    expect(send(MACHINE, history, { type: 'restore' })).toBe(history)
    const early = run(MACHINE, [write, write, write, { type: 'restore' }])
    expect(send(MACHINE, early, { type: 'restore' })).toBe(early)
  })

  test('VACUUM keeps the commits, but its note does not say that it leaves the log alone', () => {
    expect(run(MACHINE, [...four, { type: 'vacuum' }]).at(-1)?.note).not.toMatch(/not touched/)
  })

  test('a file without a commit changes no version, and VACUUM removes it', () => {
    const s = after(write, { type: 'crash' })
    expect(rowsIn(liveFiles(s.log, 0))).toBe(3000)
    expect(s.storage).toHaveLength(4)
    expect(after(write, { type: 'crash' }, { type: 'vacuum' }).storage).toHaveLength(3)
  })

  // In any order of events the latest version is readable, and a read that works has every file.
  test('holds for every order of events', () => {
    const seen = new Set<string>()
    const visit = (events: DeltaEvent[]) => {
      const history = run(MACHINE, events)
      const { s } = stateOf(MACHINE, history)
      const key = JSON.stringify(s)
      if (seen.has(key)) return
      seen.add(key)
      const { question } = stateOf(MACHINE, history)
      if (question) expect(new Set(question.options).size).toBe(question.options.length)
      if (events.length < 6) playThrough(MACHINE, history)
      if (s.log.length > 0) expect(missing(s, latest(s))).toEqual([])
      if (s.read?.rows != null) {
        expect(missing(s, s.read.version)).toEqual([])
        expect(s.read.rows).toBe(rowsIn(liveFiles(s.log, s.read.version)))
      }
      if (s.day > 7 && !s.log.some((c) => c.day > 7))
        expect(
          s.storage.every((f) => statusOf(s, f) === 'live' || statusOf(s, f) === 'uncommitted'),
        ).toBe(true)
      if (events.length < 7)
        for (const e of EVENTS) if (send(MACHINE, history, e) !== history) visit([...events, e])
    }
    visit([])
    expect(seen.size).toBeGreaterThan(50)
  })

  test('Forward asks once, restores, and ends with a read that fails', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.log.at(-1)?.op).toBe('RESTORE')
    expect(s.read).toMatchObject({ version: 1, rows: null })
  })

  test('code fits a phone', () => {
    for (const line of [...code(null, after()).lines, ...COMMITS.flatMap((_, v) => commitJson(v))])
      expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('delta-log-versions visual', () => {
  test('time travel works before VACUUM and fails after it', async () => {
    const user = userEvent.setup()
    const { container } = render(<DeltaLogVersions />)
    for (let i = 0; i < 5; i++) await user.click(button('Forward'))
    await user.click(radio('4,000 orders'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it')
    expect(readout('orders the read returns')).toBe('4,000')
    expect(place('_delta_log').getAllByText('read')).toHaveLength(2)
    await user.click(button('VACUUM 8 days later'))
    await user.click(button('RESTORE to 1'))
    expect(readout('orders after RESTORE')).toBe('fails')
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('a commit decides which files are live', async () => {
    const user = userEvent.setup()
    const { container } = render(<CommitFiles />)
    expect(screen.getAllByText('live')).toHaveLength(3)
    await user.click(radio('version 2'))
    expect(screen.getAllByText('removed')).toHaveLength(2)
    expect(screen.getAllByText('live')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('deletion vectors write one row instead of a file', async () => {
    const user = userEvent.setup()
    const { container } = render(<UpdateFiles />)
    expect(screen.getByText(/Rows written: 1,000/)).toBeInTheDocument()
    await user.click(radio('on'))
    expect(screen.getByText(/Rows written: 1\./)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a timestamp reads the last commit before it', async () => {
    const { container } = render(<TimestampVersion />)
    expect(screen.getByText(/you read version 1/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '640' } })
    expect(screen.getByText(/exactly on the commit of version 2/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a longer retention keeps more files', async () => {
    const { container } = render(<VacuumWindow />)
    expect(screen.getAllByText('deleted')).toHaveLength(2)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '14' } })
    expect(screen.getAllByText('deleted')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the path leads to one object and its files', async () => {
    const user = userEvent.setup()
    const { container } = render(<CatalogLevels />)
    expect(screen.getAllByText('chosen')).toHaveLength(3)
    await user.click(radio('main.sales.partner_prices'))
    expect(screen.getByRole('cell', { name: 'external table' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
