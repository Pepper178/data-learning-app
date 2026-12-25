import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import {
  age,
  CODE,
  dead,
  FREEZE_MAX_AGE,
  kept,
  machine,
  readerQty,
  stopLimit,
  tuples,
  verbose,
  type VacuumEvent,
  type VacuumState,
} from './models/pg-vacuum-horizon'
import { BLOCKERS, cost, looksPast, maxMbPerS, trigger } from './models/pg-vacuum-views'
import PgVacuumHorizon, {
  PgAutovacuumTrigger,
  PgVacuumBlockers,
  PgVacuumCost,
  PgVacuumReuse,
  PgXidWraparound,
} from './pg-vacuum-horizon'
import { registry } from './registry'

const SELL: VacuumEvent = { type: 'update', product: 7 }
const VACUUM: VacuumEvent = { type: 'vacuum' }
const OPEN: VacuumEvent = { type: 'open' }
const CLOSE: VacuumEvent = { type: 'close' }
const XIDS: VacuumEvent = { type: 'xids' }
const after = (...events: VacuumEvent[]) => stateOf(machine, run(machine, events))

describe('pg-vacuum-horizon model', () => {
  test('a question that was not answered is dropped, so its answer never goes stale', () => {
    // Session B holds everything back, the question is left open, and then B ends.
    const s = after(OPEN, SELL, VACUUM, VACUUM)
    expect(s.question).toBeNull()
    expect(after(OPEN, SELL, VACUUM, VACUUM, CLOSE, VACUUM).question).toBeNull()
    expect(after(OPEN, SELL, VACUUM, VACUUM, SELL, VACUUM).question?.answer).toBe('0 of 2')
  })

  test('freezing counts age from the next xid, and stops at an old snapshot', () => {
    const s = after(SELL, OPEN, XIDS, { type: 'autovacuum' }, VACUUM)
    // Everything older than B's snapshot is frozen; the horizon itself stays put.
    expect(tuples(s).every((t) => t.frozen)).toBe(true)
    expect(s.relfrozenxid).toBe(802)
  })

  test('vacuum removes versions that died before the snapshot, and keeps later ones', () => {
    const s = after(SELL, OPEN, SELL, SELL, VACUUM, VACUUM)
    expect(s.report).toMatchObject({ removed: 1, kept: 2, cutoff: 802, age: 2 })
    expect(after(SELL, OPEN, SELL, SELL, VACUUM).question?.answer).toBe('1 of 3')
    expect(
      after(SELL, OPEN, SELL, SELL, VACUUM, VACUUM, CLOSE, VACUUM, VACUUM).report,
    ).toMatchObject({ removed: 2, kept: 0 })
  })

  test('freed space is reused; only VACUUM FULL or an empty last page makes the file shorter', () => {
    const six = Array<VacuumEvent>(6).fill(SELL)
    expect(after(...six).pages).toHaveLength(2)
    const clean = after(...six, VACUUM, VACUUM)
    expect(clean.pages).toHaveLength(2)
    expect(after(...six, VACUUM, VACUUM, SELL, SELL, SELL).pages).toHaveLength(2)
    expect(after(...six, VACUUM, VACUUM, { type: 'full' }).pages).toHaveLength(1)
  })

  test('autovacuum skips at the threshold, and age forces it whatever the threshold', () => {
    const auto: VacuumEvent = { type: 'autovacuum' }
    expect(after(SELL, SELL, auto).vacuum).toBeNull()
    expect(after(SELL, SELL, SELL, auto).vacuum?.auto).toBe(true)
    const s = after(XIDS, auto, VACUUM)
    expect(tuples(s).every((t) => t.frozen)).toBe(true)
    expect(age(s)).toBe(0)
  })

  test('an open snapshot stops freezing until the server refuses new xids; ending it cures it', () => {
    const stuck = [OPEN, XIDS, VACUUM, VACUUM, XIDS, XIDS, XIDS, XIDS]
    const s = after(...stuck)
    expect(s.nextXid).toBe(stopLimit(s))
    expect(after(...stuck, SELL)).toEqual(s)
    expect(age(after(...stuck, VACUUM, VACUUM))).toBeGreaterThan(FREEZE_MAX_AGE)
    const cured = after(...stuck, CLOSE, VACUUM, VACUUM, SELL)
    expect(dead(cured)).toHaveLength(1)
  })

  // Whatever happens: session B keeps reading the same row, every product has one live
  // version, and no unfrozen xid is older than relfrozenxid.
  test('holds for every sequence of up to five events', () => {
    const events: VacuumEvent[] = [SELL, OPEN, CLOSE, VACUUM, { type: 'full' }, XIDS]
    const failures: string[] = []
    let checked = 0
    const visit = (
      history: History<VacuumState, VacuumEvent>,
      qty: number | undefined,
      d: number,
    ) => {
      const s = stateOf(machine, history)
      const reads = s.reader === null ? undefined : (qty ?? readerQty(s))
      const ok =
        readerQty(s) === reads &&
        (s.reader === null || reads !== undefined) &&
        [7, 9].every(
          (p) => tuples(s).filter((t) => t.product === p && t.xmax === null).length === 1,
        ) &&
        tuples(s).every((t) => t.frozen || t.xmin >= s.relfrozenxid) &&
        kept(s).every(() => s.reader !== null)
      if (!ok) failures.push(history.map((h) => h.event.type).join(' '))
      checked++
      if (d === 0) return
      for (const e of events) {
        const longer = send(machine, history, e)
        if (longer !== history) visit(longer, reads, d - 1)
      }
    }
    visit([], undefined, 5)
    expect(failures).toEqual([])
    expect(checked).toBeGreaterThan(3000)
  })

  test('Forward ends, whatever happened before', () => {
    for (const first of [[], [OPEN], [XIDS], [OPEN, XIDS, XIDS], [SELL, SELL, SELL, VACUUM]]) {
      let h = run(machine, first as VacuumEvent[])
      for (let i = 0; i < 40; i++) {
        const s = stateOf(machine, h)
        const e = machine.next(s) ?? { type: 'predict' as const, value: null }
        h = send(machine, h, e)
      }
      expect(machine.next(stateOf(machine, h))).toBeNull()
      expect(h.length).toBeLessThan(30)
    }
  })

  test('code and output fit the panel', () => {
    const report = after(SELL, VACUUM, VACUUM).report
    const lines = [
      ...CODE,
      ...(report ? verbose(report) : []),
      ...Object.values(BLOCKERS).flatMap((b) => b.sql),
    ]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

test('pg-vacuum-horizon: the guided run asks, keeps two versions, then frees them', async () => {
  const { container } = render(<PgVacuumHorizon />)
  const forward = button('Forward')
  const step = (times: number) => {
    for (let i = 0; i < times; i++) fireEvent.click(forward)
  }
  step(8)
  expect(forward).toHaveAttribute('aria-disabled', 'true')
  expect(place('Session B').getByText(/still reads qty 8/)).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  fireEvent.click(screen.getByRole('radio', { name: '1 of 3' }))
  click('Lock in')
  step(1)
  expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
  expect(readout('dead versions vacuum must keep')).toBe('2')
  step(20)
  expect(readout('dead versions vacuum must keep')).toBe('0')
  expect(screen.getAllByText(/\(frozen\)/)).toHaveLength(2)
})

describe('small views for the Learn steps', () => {
  test.each([
    ['pg-vacuum-reuse', PgVacuumReuse],
    ['pg-vacuum-blockers', PgVacuumBlockers],
    ['pg-autovacuum-trigger', PgAutovacuumTrigger],
    ['pg-vacuum-cost', PgVacuumCost],
    ['pg-xid-wraparound', PgXidWraparound],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('reuse: VACUUM keeps both pages, VACUUM FULL leaves one', () => {
    render(<PgVacuumReuse />)
    click('VACUUM')
    expect(screen.getByRole('region', { name: 'Page 1' })).toBeInTheDocument()
    expect(button('VACUUM')).toHaveAttribute('aria-disabled', 'true')
    click('VACUUM FULL')
    expect(screen.queryByRole('region', { name: 'Page 1' })).toBeNull()
  })

  test('trigger: the scale factor sets it, and the cap only limits it', () => {
    expect(trigger(200_000_000, '0.2', true)).toBe(40_000_050)
    expect(trigger(1_000_000_000, '0.2', true)).toBe(100_000_000)
    render(<PgAutovacuumTrigger />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: 0 } })
    expect(screen.getByText('under 1 day')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: 3 } })
    fireEvent.click(screen.getByRole('radio', { name: '0.01' }))
    expect(readout('dead tuples before autovacuum starts')).toBe('2,000,050')
  })

  test('cost: the worker must sleep at the limit, and a higher limit lets it go on', () => {
    expect(cost.step(cost.initial, { type: 'sleep' })).toBeNull()
    expect(maxMbPerS(200)).toBe(39)
    render(<PgVacuumCost />)
    click('Clean pages')
    click('Clean pages')
    expect(button('Clean pages')).toHaveAttribute('aria-disabled', 'true')
    click('Raise the limit to 1000')
    expect(button('Clean pages')).toHaveAttribute('aria-disabled', 'false')
  })

  test('wraparound: past 2^31 the row vanishes unless it is frozen', () => {
    expect([looksPast(2, false), looksPast(2.2, false), looksPast(3, true)]).toEqual([
      true,
      false,
      true,
    ])
    render(<PgXidWraparound />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } })
    expect(screen.getByText('invisible')).toBeInTheDocument()
    click('Row is frozen')
    expect(screen.getByText('visible')).toBeInTheDocument()
  })
})
