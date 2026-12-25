import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf } from './kit/sim'
import LakehouseMaintenance, {
  CommitBudget,
  LakeLayers,
  MedallionRebuild,
  TableHealth,
} from './lakehouse-maintenance'
import {
  code,
  currentSnapshot,
  filesBy,
  filesOf,
  MACHINE,
  storageMb,
  type LakeEvent,
  type LakeState,
} from './models/lakehouse-maintenance'
import { SYMPTOMS } from './models/lakehouse-views'

type Type = LakeEvent['type']
const TYPES: readonly Type[] = [
  'stream',
  'compact',
  'expire',
  'expire-all',
  'orphans',
  'manifests',
  'start-query',
  'finish-query',
]
const after = (...types: Type[]): LakeState =>
  stateOf(
    MACHINE,
    run(
      MACHINE,
      types.map((type) => ({ type })),
    ),
  ).s
const counts = (s: LakeState) => [
  filesBy(s, 'current').length,
  filesBy(s, 'old').length,
  storageMb(s),
]

describe('lakehouse-maintenance model', () => {
  test('compaction makes queries cheaper and storage larger, until expiry', () => {
    expect(counts(after('stream', 'stream'))).toEqual([9, 0, 20])
    expect(counts(after('stream', 'stream', 'compact'))).toEqual([3, 9, 38])
    expect(counts(after('stream', 'stream', 'compact', 'expire-all'))).toEqual([3, 0, 20])
  })

  test('the order matters: expiry before compaction frees nothing', () => {
    expect(counts(after('stream', 'stream', 'expire-all', 'compact'))).toEqual([3, 9, 38])
  })

  test('replaced files go only when the snapshots before compaction are old enough', () => {
    const s = ['stream', 'stream', 'compact', 'expire', 'stream', 'expire'] as const
    expect(filesBy(after(...s), 'old')).toHaveLength(9)
    expect(filesBy(after(...s, 'stream', 'expire'), 'old')).toHaveLength(0)
  })

  // Whatever the order: every listed file exists, no job loses a row (counted in MB), and a
  // query fails only if one of its files is gone.
  test('holds for every order of events', () => {
    const seen = new Set<string>()
    const visit = (state: typeof MACHINE.initial, depth: number) => {
      const { s } = state
      const key = JSON.stringify(s)
      if (seen.has(key)) return
      seen.add(key)
      const stored = new Set(s.storage.map((f) => f.name))
      if (!s.snapshots.every((x) => filesOf(x).every((f) => stored.has(f))))
        throw new Error(`Missing file: ${key}`)
      if (filesBy(s, 'current').reduce((n, f) => n + f.mb, 0) !== s.day * 6)
        throw new Error(`Rows lost: ${key}`)
      if (s.query?.state === 'running' && !s.query.files.every((f) => stored.has(f)))
        throw new Error(`Query should have failed: ${key}`)
      if (depth === 0) return
      for (const type of TYPES) {
        const to = MACHINE.step(state, { type })?.state
        if (to) visit(to, depth - 1)
      }
    }
    visit(MACHINE.initial, 6)
    expect(seen.size).toBeGreaterThan(200)
  })

  test('Forward asks once and ends with a tidy table', () => {
    let history = run(MACHINE, [])
    let asked = 0
    for (let i = 0; i < 40; i++) {
      const { question } = stateOf(MACHINE, history)
      if (question && question.prediction === undefined) {
        asked += 1
        expect(question.answer).toBe('It goes up')
        history = send(MACHINE, history, { type: 'predict', value: null })
      }
      const e = MACHINE.next(stateOf(MACHINE, history))
      if (!e) break
      history = send(MACHINE, history, e)
    }
    const { s } = stateOf(MACHINE, history)
    expect(asked).toBe(1)
    expect(MACHINE.next(stateOf(MACHINE, history))).toBeNull()
    expect(filesBy(s, 'old')).toEqual([])
    expect(filesBy(s, 'orphan')).toEqual([])
    expect(currentSnapshot(s).manifests).toHaveLength(1)
    const lines = [
      ...code(null).lines,
      ...Object.values(SYMPTOMS).flatMap((x) => [...x.sql, ...x.output]),
    ]
    expect(code({ type: 'expire' }).lines).toContain('  older_than => <1 day ago>);')
    expect(code({ type: 'expire-all' }).lines).toContain('  older_than => <now>);')
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('lakehouse-maintenance visual', () => {
  test('predict the storage, then see the small files stay', async () => {
    const user = userEvent.setup()
    const { container } = render(<LakehouseMaintenance />)
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    await user.click(screen.getByRole('radio', { name: 'It goes down' }))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent(
      'You said: It goes down. Result: It goes up.',
    )
    expect(place('Files only older snapshots list').getByText('d1-1, 2 MB')).toBeInTheDocument()
    expect(readout('data files a query opens')).toBe('3')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('expiring too much breaks a long query', async () => {
    const user = userEvent.setup()
    render(<LakehouseMaintenance />)
    await user.click(button('Start a long query'))
    await user.click(button('Compact'))
    await user.click(button('Expire all but the latest'))
    expect(place('Long query').getByText('file not found')).toBeInTheDocument()
    expect(button('Start a long query')).toBeInTheDocument()
  })
})

describe('small views of the Learn steps', () => {
  test('another engine asks the same layers', async () => {
    const user = userEvent.setup()
    const { container } = render(<LakeLayers />)
    for (let i = 0; i < 3; i++) await user.click(button('Ask the next layer'))
    expect(button('Ask the next layer')).toHaveAttribute('aria-disabled', 'true')
    await user.click(button('Swap Trino for DuckDB'))
    expect(place('Engine').getByText('DuckDB')).toBeInTheDocument()
    expect(place('Storage: MinIO').getByText('40 Parquet files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gold is right only after its job is fixed and run; silver does not matter', async () => {
    const user = userEvent.setup()
    const { container } = render(<MedallionRebuild />)
    await user.click(button('Rebuild gold'))
    await user.click(button('Fix the gold job'))
    await user.click(button('Rebuild silver'))
    expect(place('Gold: revenue').getByText('70')).toBeInTheDocument()
    await user.click(button('Rebuild gold'))
    expect(place('Gold: revenue').getByText('20')).toBeInTheDocument()
    expect(place('Gold: revenue').getByText('right')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('each check names its job', async () => {
    const user = userEvent.setup()
    const { container } = render(<TableHealth />)
    await user.click(screen.getByRole('radio', { name: 'Manifests' }))
    expect(screen.getByText('rewrite_manifests')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('one order per commit cannot keep up', async () => {
    const user = userEvent.setup()
    const { container } = render(<CommitBudget />)
    expect(readout('of commit work arrive every second')).toBe('600 s')
    await user.click(screen.getByRole('radio', { name: 'One minute of orders' }))
    expect(readout('orders per commit')).toBe('18,000')
    expect(readout('commits and snapshots a day')).toBe('1,440')
    // The quick check below asks where the checkout should write instead.
    expect(screen.queryByText(/Postgres|CDC/)).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
