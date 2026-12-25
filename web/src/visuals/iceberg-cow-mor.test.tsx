import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import IcebergCowMor, {
  CompactionSwap,
  DeleteFileKinds,
  MergeUpsert,
  RewriteOrRecord,
} from './iceberg-cow-mor'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  deletesFor,
  filesOpened,
  isDangling,
  liveRows,
  MACHINES,
  type CowMorEvent,
  type Mode,
  type TableState,
} from './models/iceberg-cow-mor'

const EVENTS: readonly CowMorEvent[] = [
  { type: 'update' },
  { type: 'delete' },
  { type: 'read' },
  { type: 'compact' },
  { type: 'compact-deletes' },
]
const MODES: readonly Mode[] = ['cow', 'pos', 'eq']
const after = (mode: Mode, ...types: CowMorEvent['type'][]): TableState =>
  stateOf(
    MACHINES[mode],
    run(
      MACHINES[mode],
      types.map((type) => ({ type })),
    ),
  ).s
const table = (s: TableState) =>
  liveRows(s)
    .map((r) => `${r.id} ${r.status}`)
    .sort()

describe('iceberg-cow-mor model', () => {
  test('copy-on-write rewrites two files; merge-on-read records and adds one small file', () => {
    expect(after('cow', 'update').last?.rows).toBe(8)
    expect(filesOpened(after('cow', 'update'))).toBe(3)
    expect(after('pos', 'update').last?.rows).toBe(2)
    expect(filesOpened(after('pos', 'update'))).toBe(6)
    expect(filesOpened(after('eq', 'update'))).toBe(5)
  })

  test('Spark keeps one position delete file per data file; Flink adds one per commit', () => {
    const pos = after('pos', 'update', 'delete').deletes
    expect(pos.map((d) => d.kind === 'pos' && [d.file, d.positions])).toEqual([
      ['data-1', [2]],
      ['data-2', [0, 1]],
    ])
    expect(after('eq', 'update', 'update', 'delete').deletes).toHaveLength(3)
  })

  test('compaction leaves position deletes listed, and the clean-up removes them', () => {
    const s = after('pos', 'update', 'compact')
    expect(s.deletes.every((d) => isDangling(s, d))).toBe(true)
    expect(s.deletes).toHaveLength(2)
    expect(s.data.map((f) => f.name)).toContain('data-3')
    expect(after('pos', 'update', 'compact', 'compact-deletes').deletes).toEqual([])
    expect(after('eq', 'update', 'compact').deletes).toEqual([])
  })

  // Whatever the order: all modes hold the same rows, compaction never changes them, and no
  // file is in the current snapshot and among the old files at once.
  test('holds for every order of events', () => {
    for (const mode of MODES) {
      const machine = MACHINES[mode]
      const seen = new Set<string>()
      const visit = (types: CowMorEvent['type'][], depth: number) => {
        const s = after(mode, ...types)
        const key = JSON.stringify(s)
        if (seen.has(key)) return
        seen.add(key)
        const writes = types.filter((t) => t === 'update' || t === 'delete')
        expect(table(s)).toEqual(table(after('cow', ...writes)))
        for (const f of [...s.data, ...s.deletes]) expect(s.old).not.toContain(f.name)
        if (mode === 'cow') expect(s.data.flatMap((f) => deletesFor(s, f))).toEqual([])
        for (const line of code(s).lines) expect(line.length).toBeLessThanOrEqual(34)
        if (depth === 0) return
        const history = run(
          machine,
          types.map((type) => ({ type })),
        )
        for (const e of EVENTS)
          if (send(machine, history, e) !== history) visit([...types, e.type], depth - 1)
      }
      visit([], 6)
      expect(seen.size).toBeGreaterThan(10)
    }
  })

  test('Forward reaches an end, and the question offers its answer', () => {
    for (const mode of MODES) {
      const machine = MACHINES[mode]
      let history = run(machine, [])
      let asked = 0
      for (let i = 0; i < 30; i++) {
        const { question } = stateOf(machine, history)
        if (question && question.prediction === undefined) {
          asked += 1
          expect(new Set(question.options).size).toBe(question.options.length)
          expect(question.options).toContain(question.answer)
          history = send(machine, history, { type: 'predict', value: null })
        }
        const e = machine.next(stateOf(machine, history))
        if (!e) break
        history = send(machine, history, e)
      }
      const { s, question } = stateOf(machine, history)
      expect(asked).toBe(1)
      expect(question?.revealed).toBe(true)
      expect(machine.next(stateOf(machine, history))).toBeNull()
      expect(s.deletes).toEqual([])
      expect(s.read?.rows).toBe(11)
    }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string | RegExp) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('iceberg-cow-mor visual', () => {
  test('copy-on-write: predict, then two whole files are written again', async () => {
    const user = userEvent.setup()
    const { container } = render(<IcebergCowMor />)
    await user.click(button('Forward'))
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
    await user.click(screen.getByRole('radio', { name: '2 rows' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You said: 2 rows. Result: 8 rows.')
    expect(readout('rows written by the last step')).toBe('8')
    expect(place('Files only older snapshots list').getByText('data-2')).toBeInTheDocument()
    expect(button('Compact data files')).toHaveAttribute('aria-disabled', 'true')
  })

  test('merge-on-read: rows are marked deleted, compaction applies them', async () => {
    const user = userEvent.setup()
    render(<IcebergCowMor />)
    await user.click(screen.getByRole('radio', { name: 'Merge-on-read, Spark' }))
    await user.click(button('Update orders 2 and 7'))
    expect(place(/^Data files/).getAllByText('deleted')).toHaveLength(2)
    expect(place(/^Delete files/).getByText(/data-1, position 2/)).toBeInTheDocument()
    expect(readout('files a full read opens')).toBe('6')
    await user.click(button('Compact data files'))
    expect(place(/^Data files/).queryByText('deleted')).not.toBeInTheDocument()
    expect(place(/^Delete files/).getAllByText('data file is gone')).toHaveLength(2)
    await user.click(button('Clean up delete files'))
    expect(place(/^Delete files/).getByText('none')).toBeInTheDocument()
  })
})

describe('small views of the Learn steps', () => {
  test('one deleted row costs a file or a note', async () => {
    const user = userEvent.setup()
    const { container } = render(<RewriteOrRecord />)
    expect(screen.getByText(/The commit writes 512 MB/)).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Merge-on-read' }))
    expect(screen.getByText(/The commit writes 2 KB/)).toBeInTheDocument()
    expect(screen.getByText('still in the table')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('each kind of delete shows its content', async () => {
    const user = userEvent.setup()
    const { container } = render(<DeleteFileKinds />)
    await user.click(screen.getByRole('radio', { name: 'Equality deletes' }))
    expect(screen.getByText(/needs no lookup/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('MERGE fails while a target row matches twice and works with the full key', async () => {
    const user = userEvent.setup()
    const { container } = render(<MergeUpsert />)
    await user.click(button('MERGE'))
    expect(place('Target: stock').getByText('North pen: 52')).toBeInTheDocument()
    expect(screen.getAllByText('two for one row')).toHaveLength(2)
    expect(button('MERGE')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('Compare the warehouse too'))
    await user.click(button('MERGE'))
    expect(place('Target: stock').getByText('North pen: 40')).toBeInTheDocument()
    expect(place('Target: stock').getByText('South pen: 15')).toBeInTheDocument()
    expect(place('Target: stock').getByText('inserted')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('compaction does not disturb a running query', async () => {
    const user = userEvent.setup()
    const { container } = render(<CompactionSwap />)
    await user.click(button('Compact'))
    expect(screen.getByText(/A new query opens 1 file\./)).toBeInTheDocument()
    await user.click(button('Reset'))
    await user.click(button('Start a query'))
    await user.click(button('Compact'))
    expect(place('Query').getByText('reads 60 files')).toBeInTheDocument()
    expect(place('Current snapshot lists').getByText('1 file of 120 MB')).toBeInTheDocument()
    expect(button('Compact')).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
  })
})
