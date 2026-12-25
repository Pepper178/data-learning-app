import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import IcebergCommit, { FolderView, MetadataTables, PointerSwap, TreeWalk } from './iceberg-commit'
import { run, send, stateOf, type History } from './kit/sim'
import {
  code,
  currentLines,
  MACHINES,
  NEW_FILES,
  orphans,
  statusOf,
  visibleFiles,
  WRITERS,
  type CommitEvent,
  type CommitState,
  type Scenario,
  type Writer,
} from './models/iceberg-commit'
import { META } from './models/iceberg-views'

const go = (writer: Writer): CommitEvent => ({ type: 'advance', writer })
const kill = (writer: Writer): CommitEvent => ({ type: 'kill', writer })
const START: CommitEvent = { type: 'start-query' }
const FINISH: CommitEvent = { type: 'finish-query' }
const SKIP: CommitEvent = { type: 'predict', value: null }
const times = (n: number, e: CommitEvent) => Array.from({ length: n }, () => e)

const after = (scenario: Scenario, ...events: CommitEvent[]) =>
  stateOf(MACHINES[scenario], run(MACHINES[scenario], events))
const files = (s: CommitState, writer: Writer) =>
  s.files.filter((f) => f.by === writer).map((f) => `${f.name} ${statusOf(s, f)}`)

/** Follows Forward to the end, skipping predictions. */
function finish(scenario: Scenario, history: History<CommitState, CommitEvent> = []) {
  const machine = MACHINES[scenario]
  for (let i = 0; i < 40; i++) {
    const longer = send(machine, history, machine.next(stateOf(machine, history)) ?? SKIP)
    if (longer === history) return history
    history = longer
  }
  throw new Error('Forward never ends')
}

describe('iceberg-commit model', () => {
  test('nothing is visible until the swap, then everything is', () => {
    const counts = [1, 2, 3, 4, 5].map((n) => visibleFiles(after('one', ...times(n, go('A')))))
    expect(counts).toEqual([2400, 2400, 2400, 2400, 2440])
  })

  test('a running query keeps its snapshot; the next one sees the commit', () => {
    const s = after('one', START, ...times(5, go('A')), FINISH, START, FINISH)
    expect(s.query.results).toEqual([2400, 2440])
  })

  test('the loser of the swap reuses its data files and manifest and keeps both appends', () => {
    const lost = [go('A'), go('A'), go('B'), go('B'), go('B'), go('A')]
    const refused = after('race', ...lost)
    expect(refused.writers.A?.phase).toBe('refused')
    expect(visibleFiles(refused)).toBe(2425)
    expect(files(refused, 'A')).toEqual([
      'a-data pending',
      'a-m0.avro pending',
      'snap-71-1.avro refused',
      '00004-a.json refused',
    ])
    const done = after('race', ...lost, go('A'), go('A'), go('A'))
    expect(visibleFiles(done)).toBe(2465)
    expect(files(done, 'A')).toEqual([
      'a-data in-table',
      'a-m0.avro in-table',
      '00004-a.json orphan',
      'snap-71-2.avro in-table',
      '00005-a.json in-table',
    ])
  })

  test('a writer that builds its manifest list after the other commit is not refused', () => {
    const s = after('race', ...times(3, go('B')), ...times(3, go('A')))
    expect(s.writers.A).toMatchObject({ phase: 'committed', attempts: 1 })
    expect(visibleFiles(s)).toBe(2465)
  })

  test('a killed writer leaves orphans and the table as it was', () => {
    const s = after('one', START, ...times(4, go('A')), kill('A'))
    expect(visibleFiles(s)).toBe(2400)
    expect(orphans(s)).toBe(43)
    expect(MACHINES.one.step(s, go('A'))).toBeNull()
  })

  // Whatever the order: the table holds the committed appends and nothing else, a query
  // reads what was current when it started, and the answer to a prediction is the outcome.
  test('holds for every order of events', () => {
    const events = [go('A'), go('B'), kill('A'), kill('B'), START, FINISH]
    for (const scenario of ['one', 'race'] as const) {
      const machine = MACHINES[scenario]
      const seen = new Set<string>()
      const visit = (s: CommitState, expectedRead: number | null) => {
        const key = JSON.stringify([s, expectedRead])
        if (seen.has(key)) return
        seen.add(key)
        const committed = WRITERS.filter((w) => s.writers[w]?.phase === 'committed')
        const total = committed.reduce((sum, w) => sum + NEW_FILES[w], 2400)
        if (visibleFiles(s) !== total) throw new Error(`Table is wrong: ${key}`)
        if (s.query.running && visibleFiles(s, s.query.running) !== expectedRead)
          throw new Error(`Query is wrong: ${key}`)
        const q = s.question
        if (q && (!q.options.includes(q.answer) || new Set(q.options).size !== 3))
          throw new Error(`Question is wrong: ${key}`)
        if (q?.kind === 'race' && q.revealed && !q.answer.startsWith('Refused'))
          throw new Error(`Race answer is wrong: ${key}`)
        for (const line of code(s)) if (line.length > 34) throw new Error(`Too long: ${line}`)
        for (const e of events) {
          const to = machine.step(s, e)?.state
          // Two finished queries are enough to cover every order.
          if (!to || to.query.results.length > 2) continue
          visit(to, e.type === 'start-query' ? visibleFiles(to) : expectedRead)
        }
      }
      visit(machine.initial, 2400)
      expect(seen.size).toBeGreaterThan(50)
    }
  })

  test('Forward reaches an end from the start and after a kill at any step', () => {
    for (const scenario of ['one', 'race'] as const) {
      const all = finish(scenario)
      const end = stateOf(MACHINES[scenario], all)
      expect(visibleFiles(end)).toBe(scenario === 'one' ? 2440 : 2465)
      expect(end.query.results).toEqual([2400])
      for (let i = 1; i < all.length; i++)
        for (const writer of WRITERS)
          finish(scenario, send(MACHINES[scenario], all.slice(0, i), kill(writer)))
    }
  })

  test('the marked code lines are the ones the event ran', () => {
    const marked = (s: CommitState, e: CommitEvent) => currentLines(e, s).map((i) => code(s)[i])
    expect(marked(after('one', go('A')), go('A'))).toContain('INSERT INTO orders')
    const swapped = marked(after('one', ...times(5, go('A'))), go('A'))
    expect(swapped).toContain("  = '00003.json';")
    expect(swapped).toContain('-- UPDATE 1: swapped')
    expect(marked(after('one', START), START)).toEqual(['SELECT count(*) FROM orders;'])
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('iceberg-commit visual', () => {
  test('one writer: the prediction, the swap, and a query that keeps its snapshot', async () => {
    const user = userEvent.setup()
    const { container } = render(<IcebergCommit />)
    for (let i = 0; i < 5; i++) await user.click(button('Forward'))
    expect(place('Data files').getByText('not in table yet')).toBeInTheDocument()
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])

    await user.click(screen.getByRole('radio', { name: '2,400 files' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
    expect(place('Catalog').getByText('00004-a.json')).toBeInTheDocument()
    expect(place('Query').getByText(/snapshot 38, 2,400 files/)).toBeInTheDocument()
    expect(readout('data files a new query reads')).toBe('2,440')
  })

  test('race: the loser is refused; changing the scenario starts again', async () => {
    const user = userEvent.setup()
    render(<IcebergCommit />)
    await user.click(screen.getByRole('radio', { name: 'Two writers race' }))
    for (let i = 0; i < 5; i++) await user.click(button('Forward'))
    await user.click(button('Skip'))
    await user.click(button('Forward'))
    expect(place('Writer A').getByText('swap refused')).toBeInTheDocument()
    expect(screen.getByText('-- UPDATE 0: refused')).toBeInTheDocument()
    await user.click(button('Back'))
    expect(place('Writer A').getByText('ready to swap')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'One writer' }))
    expect(button('Back')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('region', { name: 'Writer B' })).not.toBeInTheDocument()
  })

  test('a killed writer changes nothing for readers and leaves orphans', async () => {
    const user = userEvent.setup()
    render(<IcebergCommit />)
    await user.click(button('A: Write data files'))
    await user.click(button('Kill writer A'))
    expect(place('Data files').getByText('orphan')).toBeInTheDocument()
    expect(readout('data files a new query reads')).toBe('2,400')
    expect(readout('orphan files in storage')).toBe('40')
  })
})

describe('small views of the Learn steps', () => {
  test('a folder listing counts whatever the job has written so far', async () => {
    const user = userEvent.setup()
    const { container } = render(<FolderView />)
    const counted = async () => {
      await user.click(button('Query: count rows'))
      return place('Query').getByText(/count/).textContent.trim()
    }
    expect(await counted()).toBe('count(*) = 200')
    await user.click(button('Job: delete old files'))
    expect(await counted()).toBe('count(*) = 0')
    await user.click(button('Job: write a new file'))
    expect(await counted()).toBe('count(*) = 100')
    await user.click(button('Job: write a new file'))
    expect(await counted()).toBe('count(*) = 200')
    expect(button('Job: write a new file')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the tree leads to 40 files and skips two manifests', async () => {
    const user = userEvent.setup()
    const { container } = render(<TreeWalk />)
    for (let i = 0; i < 4; i++) await user.click(button('Follow the next name'))
    expect(place('Manifest list').getAllByText('skipped')).toHaveLength(2)
    expect(place('Data files to open').getByText(/40 files named by a-m0.avro/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    await user.click(button('Reset'))
    expect(place('Data files to open').getByText('not known yet')).toBeInTheDocument()
  })

  test('the swap does not touch the running query; Reset returns to just before it', async () => {
    const user = userEvent.setup()
    const { container } = render(<PointerSwap />)
    await user.click(button('Swap the pointer'))
    expect(place('Catalog').getByText('00004-a.json')).toBeInTheDocument()
    expect(place('Query').getByText(/snapshot 38, 2,400 files/)).toBeInTheDocument()
    await user.click(button('Finish the query'))
    await user.click(button('Start a query'))
    expect(place('Query').getByText(/snapshot 71, 2,440 files/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    await user.click(button('Reset'))
    expect(place('Catalog').getByText('00003.json')).toBeInTheDocument()
  })

  test('each metadata table shows its level, and all agree on the file count', async () => {
    const sum = (view: { rows: readonly (readonly string[])[] }) =>
      view.rows.reduce((n, row) => n + Number(row.at(-1)), 0)
    expect(Object.values(META).map(sum)).toEqual([2465, 2465, 2465])
    for (const { sql } of Object.values(META))
      for (const line of sql) expect(line.length).toBeLessThanOrEqual(34)

    const user = userEvent.setup()
    const { container } = render(<MetadataTables />)
    await user.click(screen.getByRole('radio', { name: 'orders.files' }))
    expect(screen.getByRole('row', { name: '2026-12-05 40' })).toBeInTheDocument()
    expect(screen.getByText(/Read from the 3 manifests/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
