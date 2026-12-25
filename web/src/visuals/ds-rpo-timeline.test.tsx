import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsRpoTimeline, {
  DsCopiesSurvive,
  DsDumpChecks,
  DsRetryByKey,
  DsRpoRto,
  DsTimeoutUnknown,
} from './ds-rpo-timeline'
import { run, stateOf } from './kit/sim'
import { DUMP_CHECKS, outage, RETRY } from './models/ds-failure-views'
import {
  archivedTo,
  code,
  downtime,
  lost,
  machine,
  restoreCode,
  type RecoveryEvent,
  type Setup,
} from './models/ds-rpo-timeline'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = RecoveryEvent | PredictEvent
const SETUPS: Setup[] = (['dump', 'wal', 'replica'] as const).flatMap((protection) => [
  { protection, offsite: false },
  { protection, offsite: true },
])
const WAIT: Event = { type: 'wait' }
const RESTORE: Event = { type: 'restore' }
const ARCHIVE: Event = { type: 'archive' }
const SPOIL: Event = { type: 'spoil' }
const TEST: Event = { type: 'test' }
const SKIP: Event = { type: 'predict', value: null }
const fail = (kind: 'disk' | 'drop' | 'vm'): Event => ({ type: 'fail', kind })
const EVENTS = [WAIT, ARCHIVE, SPOIL, fail('disk'), fail('drop'), fail('vm'), RESTORE]
/** Tuesday 18:00, with a backup from 02:00. */
const DAY = Array<Event>(5).fill(WAIT)

function after(setup: Setup, ...events: Event[]) {
  const m = machine(setup)
  return stateOf(m, run(m, events)).s
}
const result = (setup: Setup, ...events: Event[]) => {
  const m = machine(setup)
  const s = toEnd(m, stateOf(m, run(m, events)), SKIP).s
  return [lost(s), downtime(s)]
}
const DUMP: Setup = { protection: 'dump', offsite: false }
const WAL: Setup = { protection: 'wal', offsite: false }
const REPLICA: Setup = { protection: 'replica', offsite: false }

describe('ds-rpo-timeline model', () => {
  test('each protection has its own loss', () => {
    expect(result(DUMP, ...DAY, fail('disk'))).toEqual(['16 h 4 min', 40])
    expect(result(WAL, ...DAY, fail('disk'))).toEqual(['4 min', 31])
    expect(result(REPLICA, ...DAY, fail('disk'))).toEqual(['nothing', 0.5])
    expect(result(REPLICA, ...DAY, fail('drop'))[0]).toBe('nothing')
    expect(result(DUMP, ...DAY, fail('drop'))[0]).toBe('16 h 4 min')
  })

  test('backups on the lost VM are gone, off-site ones are not', () => {
    for (const s of [DUMP, WAL, REPLICA])
      expect(result(s, ...DAY, fail('vm'))[0]).toBe('everything')
    expect(result({ ...WAL, offsite: true }, ...DAY, fail('vm'))).toEqual(['4 min', 91])
  })

  test('a late archive loses its gap; repairing it in time closes the gap', () => {
    const late = [WAIT, ARCHIVE, WAIT, WAIT]
    expect(result(WAL, ...late, fail('disk'))[0]).toBe('8 h 4 min')
    expect(result(WAL, ...late, ARCHIVE, fail('disk'))[0]).toBe('4 min')
    // After a bad migration the server still has the WAL: Forward repairs the archive first.
    expect(result(WAL, ...late, fail('drop'))[0]).toBe('nothing')
    expect(lost(after(WAL, ...late, fail('drop'), RESTORE))).toBe('8 h 4 min')
  })

  test('a broken newest backup costs a day with dumps, and only time with WAL', () => {
    expect(result(DUMP, ...DAY, SPOIL, fail('disk'))).toEqual(['40 h 4 min', 50])
    expect(result(WAL, ...DAY, SPOIL, fail('disk'))).toEqual(['4 min', 65])
    expect(result(DUMP, ...DAY, SPOIL, TEST, fail('disk'))[0]).toBe('4 min')
  })

  test('no base backup is made while the archive refuses WAL', () => {
    expect(after(WAL, ARCHIVE, WAIT).backups).toHaveLength(1)
    expect(after(WAL, ARCHIVE, SPOIL, TEST).backups.at(-1)?.ok).toBe(false)
  })

  test.each(SETUPS)('holds in every reachable state: %o', (setup) => {
    const m = machine(setup)
    for (const { s, question } of reachable(m, EVENTS, 40_000)) {
      const point = s.recovered?.point ?? null
      if (s.failed && point !== null) {
        expect(point).toBeLessThanOrEqual(s.failed.at)
        if (setup.protection !== 'replica') expect(s.backups.some((b) => b.ok)).toBe(true)
      }
      if (question) {
        expect(question.options).toContain(question.answer)
        if (question.revealed) expect(question.answer).toBe(lost(s))
      }
      expect(toEnd(m, { s, question }, SKIP).s.recovered).not.toBeNull()
      // The recovery axis ends at 180 minutes.
      expect(downtime(s)).toBeLessThanOrEqual(180)
      for (const line of [...code(setup), ...restoreCode(setup, s)])
        expect(line.length).toBeLessThanOrEqual(34)
    }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

test('ds-rpo-timeline: the guided run asks, then loses the day; WAL stops before the drop', () => {
  render(<DsRpoTimeline />)
  for (let i = 0; i < 9; i++) click('Forward')
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  pick('16 h 4 min')
  click('Lock in')
  click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
  expect(readout('data lost (RPO)')).toBe('16 h 4 min')
  expect(readout('downtime (RTO)')).toBe('40 min')

  pick('Base backup + WAL')
  expect(readout('data lost (RPO)')).toBe('–')
  click('A migration drops a table')
  click('Skip')
  click('Forward')
  expect(readout('data lost (RPO)')).toBe('nothing')
  expect(screen.getByText(/2026-12-07 22:03:59/)).toBeInTheDocument()
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-timeout-unknown', DsTimeoutUnknown],
    ['ds-retry-by-key', DsRetryByKey],
    ['ds-rpo-rto', DsRpoRto],
    ['ds-dump-checks', DsDumpChecks],
    ['ds-copies-survive', DsCopiesSurvive],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('retry: every complete run leaves one copy', () => {
    for (const s of reachable(RETRY, [{ type: 'statement' as const }, { type: 'again' as const }]))
      if (s.done === 2) expect(s.copies).toBe(1)
    render(<DsRetryByKey />)
    const table = within(screen.getByRole('region', { name: 'marts.fct_orders' }))
    click('Delete by key')
    expect(table.getByText(/Readers count/)).toHaveTextContent('0 of 3')
    click('Crash here, then retry')
    click('Delete by key')
    click('Insert the batch')
    expect(table.getByText(/Readers count/)).toHaveTextContent('3 of 3')
  })

  test('timeout: the client sees the same, whatever happened', () => {
    render(<DsTimeoutUnknown />)
    for (const cause of ['Request lost', 'Server crashed', 'Reply lost', 'Server too slow']) {
      pick(cause)
      expect(screen.getByText('no answer after 10 s')).toBeInTheDocument()
    }
  })

  test('RPO and RTO: loss counts from the last dump, downtime follows the size', () => {
    expect(outage(16, 30)).toEqual({ lastDump: 12, lostH: 4, downH: 2 })
    expect(outage(18, 30).lostH).toBe(0)
    render(<DsRpoRto />)
    fireEvent.change(screen.getAllByRole('slider')[1] as HTMLElement, { target: { value: 100 } })
    expect(screen.getByText('5 h 30 min')).toBeInTheDocument()
  })

  test('only the restore finds the bad dump; only the off-site copy survives the VM', () => {
    render(<DsDumpChecks />)
    pick('Restore and compare')
    expect(screen.getByText(/Problem found/)).toBeInTheDocument()
    for (const { lines } of Object.values(DUMP_CHECKS))
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
    render(<DsCopiesSurvive />)
    pick('The VM is lost')
    expect(screen.getAllByText('can help')).toHaveLength(1)
  })
})

describe('ds-rpo-timeline: notes and readouts agree with what happened', () => {
  const after = (protection: Setup['protection'], ...events: RecoveryEvent[]) => {
    const m = machine({ protection, offsite: false })
    const history = run(m, events)
    return { s: stateOf(m, history).s, note: history.at(-1)?.note }
  }

  test('with a replica, a stuck archive does not make a dead disk cost more', () => {
    const { note } = after('replica', { type: 'archive' }, { type: 'wait' }, { type: 'wait' })
    expect(note).not.toMatch(/grown to nothing/)
    expect(note).toMatch(/replica still covers a dead disk/)
  })

  test('without a readable backup a bad migration costs the table, not the whole database', () => {
    const { s, note } = after(
      'wal',
      { type: 'spoil' },
      { type: 'fail', kind: 'drop' },
      { type: 'restore' },
      { type: 'restore' },
    )
    expect(lost(s)).toBe('table merchants')
    expect(note).toMatch(/The other tables are still there/)
  })

  test('after a bad migration the server still sends its last WAL', () => {
    const { s } = after('wal', { type: 'fail', kind: 'drop' })
    expect(archivedTo(s)).toBe(s.failed?.at)
    expect(archivedTo(after('wal', { type: 'fail', kind: 'disk' }).s)).toBe(s.now)
  })

  test('a dump cut off among the data has every table, but not every row', () => {
    expect(DUMP_CHECKS.restore.lines.join()).not.toMatch(/MISSING/)
    expect(DUMP_CHECKS.restore.lines.at(-1)).toMatch(/report_dashboard +37 +0$/)
  })
})
