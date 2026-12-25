import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowIdempotentRerun, {
  AirflowFileSwap,
  AirflowRetryWaits,
  AirflowRunTwice,
  AirflowTimeoutChoice,
} from './airflow-idempotent-rerun'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  CODE,
  DAY_ROWS,
  isCopy,
  loadMachine,
  TRIES,
  rows,
  type LoadEvent,
  type Write,
} from './models/airflow-idempotent-rerun'
import { STOCK_CODE, tries } from './models/airflow-retry-views'

const WRITES: Write[] = ['append', 'delete-insert', 'transaction']
const EVENTS: LoadEvent[] = (['start', 'statement', 'crash', 'clear'] as const).map((type) => ({
  type,
}))
const SKIP = { type: 'predict', value: null } as const

describe('model', () => {
  test('replacing writes end with every row once, whatever crashes', () => {
    for (const w of ['delete-insert', 'transaction'] as const)
      for (const { s } of reachable(loadMachine(w), EVENTS, 20000)) {
        expect(s.tries).toBeLessThanOrEqual(s.maxTries)
        if (s.task !== 'success') continue
        expect(rows(s.committed)).toBe(DAY_ROWS)
        expect(s.committed.some((_, i) => isCopy(s.committed, i))).toBe(false)
      }
  })

  test('with one transaction readers never see a part of the day', () => {
    for (const { s } of reachable(loadMachine('transaction'), EVENTS, 20000)) {
      expect([0, DAY_ROWS]).toContain(rows(s.committed))
      if (s.task !== 'running') expect(s.open).toEqual([])
    }
  })

  test('clearing keeps the try number and allows retries=2 again', () => {
    const machine = loadMachine('append')
    const go = (from: typeof machine.initial, ...types: LoadEvent['type'][]) =>
      types.reduce((state, type) => {
        const out = machine.step(state, { type })
        if (!out) throw new Error(`impossible: ${type}`)
        return out.state
      }, from)
    const crash = ['start', 'crash'] as const
    const failed = go(machine.initial, ...crash, ...crash, ...crash)
    expect(failed.s).toMatchObject({ task: 'failed', tries: TRIES })
    const again = go(failed, 'clear', ...crash)
    expect(again.s).toMatchObject({ task: 'up_for_retry', tries: TRIES + 1 })
    expect(go(again, ...crash, ...crash).s).toMatchObject({ task: 'failed', tries: 2 * TRIES })
  })

  test('a waiting task can always start', () => {
    for (const w of WRITES) {
      const machine = loadMachine(w)
      for (const state of reachable(machine, EVENTS, 20000))
        if (state.s.task === 'scheduled' || state.s.task === 'up_for_retry')
          expect(machine.step(state, { type: 'start' })).not.toBeNull()
    }
  })

  test('an append keeps every committed row', () => {
    const machine = loadMachine('append')
    const seen = reachable(machine, EVENTS, 20000).map(({ s }) => rows(s.committed))
    expect(Math.max(...seen)).toBeGreaterThan(2 * DAY_ROWS)
    expect(rows(toEnd(machine, machine.initial, SKIP).s.committed)).toBe(2000)
  })

  test('the predicted number is what Forward shows', () => {
    for (const w of WRITES) {
      const machine = loadMachine(w)
      const end = toEnd(machine, machine.initial, SKIP)
      expect(end.question?.revealed).toBe(true)
      expect(end.question?.answer).toBe(rows(end.s.committed).toLocaleString('en-US'))
    }
  })

  test('backoff outlasts the outage with fewer retries', () => {
    expect(tries(4, false).map((t) => t.at)).toEqual([0, 5, 10, 15, 20])
    expect(tries(4, false).at(-1)?.ok).toBe(false)
    expect(tries(3, true)).toEqual([
      { at: 0, ok: false },
      { at: 5, ok: false },
      { at: 15, ok: false },
      { at: 35, ok: true },
    ])
  })

  test('code fits 34 columns', () => {
    for (const line of [...Object.values(CODE).flat(), ...Object.values(STOCK_CODE).flat()])
      expect(line.length).toBeLessThanOrEqual(34)
  })
})

const click = async (...names: string[]) => {
  for (const name of names) await userEvent.click(screen.getByRole('button', { name }))
}
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

test('a crashed append is loaded again on top of its first rows', async () => {
  const { container } = render(<AirflowIdempotentRerun />)
  await click('Forward', 'Forward', 'Forward')
  await pick('1,200')
  await click('Lock in', 'Forward', 'Forward', 'Forward', 'Forward', 'Forward')
  expect(screen.getByText(/You said: 1,200/)).toBeInTheDocument()
  const table = place('Table payments_daily, one day')
  expect(table.getByText('2,000 rows for readers')).toBeInTheDocument()
  expect(table.getAllByText('a second time')).toHaveLength(2)
  expect(await seriousViolations(container)).toEqual([])
})

test('a transaction shows the old day until it commits', async () => {
  render(<AirflowIdempotentRerun />)
  await pick('One transaction')
  await click('Forward')
  for (let i = 0; i < 5; i++) await click('Run the next statement')
  await click('Clear the task', 'Forward', 'Forward', 'Forward')
  const table = place('Table payments_daily, one day')
  expect(table.getByText('1,200 rows for readers')).toBeInTheDocument()
  expect(table.getAllByText('not committed')).toHaveLength(1)
  await click('Kill the worker')
  expect(table.queryByText('not committed')).not.toBeInTheDocument()
  expect(table.getAllByText('committed')).toHaveLength(3)
})

describe('small views', () => {
  test('the upsert keeps two rows', async () => {
    render(<AirflowRunTwice />)
    await click('Run the task', 'Run it again')
    expect(screen.getAllByText('a copy')).toHaveLength(2)
    await pick('INSERT … ON CONFLICT')
    await click('Run the task', 'Run it again')
    expect(screen.queryByText('a copy')).not.toBeInTheDocument()
    expect(screen.getAllByText('written 2 times')).toHaveLength(2)
  })

  test('a crash cuts the file only when it is written in place', async () => {
    render(<AirflowFileSwap />)
    await click('Write half', 'Crash')
    expect(place('Disk').getByText('250 lines, cut')).toBeInTheDocument()
    await pick('Temporary file, then swap')
    await click('Write half', 'Crash')
    expect(place('Disk').getByText('stock.csv, yesterday')).toBeInTheDocument()
    await click('Retry, write half', 'Write the rest and swap')
    expect(place('Disk').getByText('stock.csv, new')).toBeInTheDocument()
  })

  test('three retries with backoff survive the outage', async () => {
    render(<AirflowRetryWaits />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(screen.getByText('✕ failed')).toBeInTheDocument()
    await click('retry_exponential_backoff=2')
    expect(screen.getByText('success')).toBeInTheDocument()
  })

  test('a short timeout stops a healthy run', async () => {
    const { container } = render(<AirflowTimeoutChoice />)
    expect(screen.getAllByText(/stopped after/)).toHaveLength(3)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } })
    expect(screen.getAllByText(/stopped after/)).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })
})
