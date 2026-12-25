import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import IcebergSnapshotExpiry, {
  BranchPublish,
  OrphanCleanup,
  SnapshotRollback,
  StorageGrowth,
} from './iceberg-snapshot-expiry'
import { run, send, stateOf } from './kit/sim'
import {
  BASE,
  code,
  expiring,
  MACHINE,
  orphans,
  type ExpiryEvent,
  type ExpiryState,
} from './models/iceberg-snapshot-expiry'

const after = (...types: ExpiryEvent['type'][]): ExpiryState =>
  stateOf(
    BASE,
    run(
      BASE,
      types.map((type) => ({ type })),
    ),
  )
const names = (s: ExpiryState) => s.storage.map((f) => f.name)
const TYPES: readonly ExpiryEvent['type'][] = [
  'load',
  'append',
  'crash',
  'rollback',
  'tag',
  'expire',
  'orphans',
  'travel',
]

describe('iceberg-snapshot-expiry model', () => {
  test('expiry deletes what no kept snapshot lists, and never an orphan', () => {
    const s = after('append', 'crash', 'load', 'load')
    expect(expiring(s).map((x) => x.id)).toEqual([1, 2])
    expect(names(after('append', 'crash', 'load', 'load', 'expire'))).toEqual([
      'west-1',
      'west-2',
      'lost-3',
      'east-4',
      'east-5',
    ])
  })

  test('a tag keeps its snapshot; a rolled back snapshot goes once it is old', () => {
    expect(expiring(after('tag', 'load', 'load', 'load')).map((x) => x.id)).toEqual([])
    const s = after('load', 'rollback', 'append', 'append', 'append')
    expect(expiring(s).map((x) => x.id)).toEqual([1, 2])
  })

  test('a new snapshot never gets the id of an expired one', () => {
    const s = after('load', 'rollback', 'crash', 'crash', 'crash', 'expire', 'load')
    expect(s.snapshots.map((x) => x.id)).toEqual([1, 3])
  })

  // Without a PARTITION clause a static INSERT OVERWRITE, Spark's default, replaces the whole table.
  test('the overwrite names the one partition it replaces', () => {
    const { lines, current } = code({ type: 'load' })
    expect(current.map((i) => lines[i]).join(' ')).toContain("PARTITION (warehouse = 'east')")
  })

  test('a young orphan is left alone', () => {
    expect(() => after('crash', 'orphans')).toThrow()
    expect(orphans(after('crash', 'append', 'append', 'append', 'orphans'))).toEqual([])
  })

  // Whatever the order: every file a snapshot lists exists, the current snapshot exists, and
  // cleaning up never changes what the current snapshot lists.
  test('holds for every order of events', () => {
    const seen = new Set<string>()
    const visit = (s: ExpiryState, depth: number) => {
      const key = JSON.stringify(s)
      if (seen.has(key)) return
      seen.add(key)
      const stored = new Set(names(s))
      if (!s.snapshots.some((x) => x.id === s.main)) throw new Error(`No current: ${key}`)
      if (!s.snapshots.every((x) => x.files.every((f) => stored.has(f))))
        throw new Error(`Missing file: ${key}`)
      if (depth === 0) return
      for (const type of TYPES) {
        const to = BASE.step(s, { type })?.state
        if (to) visit(to, depth - 1)
      }
    }
    visit(BASE.initial, 6)
    expect(seen.size).toBeGreaterThan(500)
  })

  test('Forward asks once and ends at a failed time travel', () => {
    let history = run(MACHINE, [])
    let asked = 0
    for (let i = 0; i < 30; i++) {
      const { question } = stateOf(MACHINE, history)
      if (question && question.prediction === undefined) {
        asked += 1
        expect(question.options).toContain(question.answer)
        expect(new Set(question.options).size).toBe(3)
        history = send(MACHINE, history, { type: 'predict', value: null })
      }
      const e = MACHINE.next(stateOf(MACHINE, history))
      if (!e) break
      history = send(MACHINE, history, e)
    }
    const { s } = stateOf(MACHINE, history)
    expect(asked).toBe(1)
    expect(MACHINE.next(stateOf(MACHINE, history))).toBeNull()
    expect(s.travel).toEqual({ id: 1, files: null })
    for (const line of code(null).lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('iceberg-snapshot-expiry visual', () => {
  test('predict what expiry deletes, then see the shared file stay', async () => {
    const user = userEvent.setup()
    const { container } = render(<IcebergSnapshotExpiry />)
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    expect(await seriousViolations(container)).toEqual([])
    await user.click(screen.getByRole('radio', { name: '3 files' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You said: 3 files. Result: 0 files.')
    expect(place('Data files in object storage').getByText('east-1')).toBeInTheDocument()
    // Snapshot 2 shared both files; when it goes as well, only the replaced one is deleted.
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(place('Data files in object storage').getByText('west-1')).toBeInTheDocument()
    expect(place('Data files in object storage').queryByText('east-1')).not.toBeInTheDocument()
    expect(readout('of it in orphan files')).toBe('100 GB')
    await user.click(button('Read snapshot 1'))
    expect(screen.getByText('failed, the snapshot is gone')).toBeInTheDocument()
  })

  test('rollback keeps the bad snapshot in storage', async () => {
    const user = userEvent.setup()
    render(<IcebergSnapshotExpiry />)
    expect(button('Roll back one snapshot')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('Overwrite east'))
    await user.click(button('Roll back one snapshot'))
    expect(place('Snapshots in metadata.json').getByText('rolled back')).toBeInTheDocument()
    expect(readout('in object storage')).toBe('300 GB')
  })
})

test('a tagged snapshot is not called rolled back once its successors have expired', async () => {
  const user = userEvent.setup()
  render(<IcebergSnapshotExpiry />)
  await user.click(button('Tag as month-end'))
  for (let i = 0; i < 4; i++) await user.click(button('Overwrite east'))
  await user.click(button('Expire snapshots'))
  const snapshots = place('Snapshots in metadata.json')
  expect(snapshots.queryByText('Snapshot 2, night 2')).not.toBeInTheDocument()
  expect(snapshots.getByText('tag month-end')).toBeInTheDocument()
})

describe('small views of the Learn steps', () => {
  test('the next load builds on the snapshot rolled back to', async () => {
    const user = userEvent.setup()
    const { container } = render(<SnapshotRollback />)
    await user.click(button('Roll back one snapshot'))
    await user.click(button('Load the next night'))
    expect(place('Snapshots in metadata.json').getAllByText('rolled back')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('expiry bounds storage', async () => {
    const user = userEvent.setup()
    const { container } = render(<StorageGrowth />)
    expect(readout('in object storage')).toBe('6.0 TB')
    await user.click(button('Expire snapshots daily'))
    expect(readout('in object storage')).toBe('1.0 TB')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '180' } })
    expect(readout('in object storage')).toBe('1.0 TB')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a cleanup that is too eager breaks the table, a safe one does not', async () => {
    const user = userEvent.setup()
    const { container } = render(<OrphanCleanup />)
    await user.click(button('Clean up: older than 7 days'))
    expect(place('Data files in object storage').queryByText('lost-1')).toBeNull()
    await user.click(button('The backfill commits'))
    expect(place('Query on the table').getByText('works')).toBeInTheDocument()
    await user.click(button('Reset'))
    await user.click(button('Clean up: older than 3 days'))
    expect(place('Data files in object storage').getByText('fill-3')).toBeInTheDocument()
    expect(place('Data files in object storage').queryByText('fill-2')).toBeNull()
    await user.click(button('The backfill commits'))
    expect(place('Query on the table').getByText('file not found')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('fast-forward works only while main has not moved', async () => {
    const user = userEvent.setup()
    const { container } = render(<BranchPublish />)
    expect(button('Fast-forward main')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('Load into audit'))
    await user.click(button('Fast-forward main'))
    expect(screen.getByText('published')).toBeInTheDocument()
    await user.click(button('Back'))
    await user.click(button('Another job writes to main'))
    await user.click(button('Fast-forward main'))
    expect(screen.getByText('refused')).toBeInTheDocument()
    expect(place('Branch main').getByText('snapshot 9')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
