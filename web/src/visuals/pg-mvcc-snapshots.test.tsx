import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import {
  code,
  committedRows,
  mvcc,
  snapshotText,
  unitsSold,
  type Isolation,
  type MvccEvent,
  type MvccState,
  type Name,
  type Scenario,
} from './models/pg-mvcc-snapshots'
import {
  activity,
  FIXES,
  horizonOf,
  nextStatement,
  verdict,
  type Fix,
} from './models/pg-mvcc-views'
import PgMvccSnapshots, {
  PgIsolationLevels,
  PgLongTransactions,
  PgLostUpdate,
  PgRowVersions,
  PgSnapshotJudge,
  PgWriteSkew,
} from './pg-mvcc-snapshots'
import { registry } from './registry'

const e = (type: 'select' | 'write' | 'commit' | 'rollback' | 'lock' | 'delete', by: Name) =>
  ({ type, by }) as MvccEvent
const LEVELS: Isolation[] = ['read-committed', 'repeatable-read', 'serializable']
const SCENARIOS: Scenario[] = ['sql', 'app', 'featured']

const after = (scenario: Scenario, iso: Isolation, ...events: MvccEvent[]) => {
  const m = mvcc(scenario, iso)
  return stateOf(m, run(m, events))
}

/** Every state within `depth` statements of the start. */
function* reachable(scenario: Scenario, iso: Isolation, depth: number): Generator<MvccState> {
  const m = mvcc(scenario, iso)
  const events = (['A', 'B'] as const).flatMap((by) =>
    (['select', 'write', 'commit', 'rollback'] as const).map((type) => e(type, by)),
  )
  const seen = new Set<string>()
  let level = [m.initial]
  for (let d = 0; d <= depth; d++) {
    yield* level
    level = level.flatMap((s) =>
      events.flatMap((event) => {
        const after = m.step(s, event)?.state
        const id = JSON.stringify(after)
        if (!after || seen.has(id)) return []
        seen.add(id)
        return [after]
      }),
    )
  }
}

describe('any order of statements', () => {
  test('SQL that computes qty - 1 never loses a sale, also when one session sells twice', () => {
    for (const iso of LEVELS)
      for (const s of reachable('sql', iso, 6))
        expect(committedRows(s)[0]?.qty).toBe(10 - unitsSold(s))
  })

  test('a question fits the state: its answer is on offer and B sold exactly one unit', () => {
    for (const scenario of SCENARIOS)
      for (const iso of LEVELS)
        for (const s of reachable(scenario, iso, 6)) {
          if (!s.question || s.question.revealed) continue
          expect(s.question.options).toContain(s.question.answer)
          if (scenario !== 'featured') expect(unitsSold(s)).toBe(1)
        }
  })

  test('Forward is never offered for a statement that cannot run', () => {
    const m = mvcc('sql', 'read-committed')
    // Seven versions fill the page: six rolled back updates.
    const full = after(
      'sql',
      'read-committed',
      ...Array.from({ length: 6 }, () => [e('write', 'B'), e('rollback', 'B')]).flat(),
      e('select', 'A'),
    )
    const next = m.next(full)
    expect(next === null || m.step(full, next) !== null).toBe(true)
  })
})

/** Follows Forward to the end, skipping predictions. */
function finish(scenario: Scenario, iso: Isolation, events: MvccEvent[] = []) {
  const m = mvcc(scenario, iso)
  let h = run(m, events)
  for (let i = 0; i < 60; i++) {
    const event = m.next(stateOf(m, h)) ?? { type: 'predict' as const, value: null }
    const longer = send(m, h, event)
    if (longer === h) return { s: stateOf(m, h), h }
    h = longer
  }
  throw new Error('Forward does not end')
}

describe('pg-mvcc-snapshots model', () => {
  test('the running list holds an unfinished xid below the highest finished one', () => {
    const s = after(
      'sql',
      'read-committed',
      e('write', 'B'),
      { type: 'other', sells: false },
      e('select', 'A'),
    )
    const snap = s.sessions.A.snapshot
    expect(snap && snapshotText(snap)).toBe('801:803:801')
    // Without the later commit, 801 is simply not below xmax.
    const alone = after('sql', 'read-committed', e('write', 'B'), e('select', 'A')).sessions.A
      .snapshot
    expect(alone && snapshotText(alone)).toBe('801:801:')
  })

  test('two sales: SQL never loses one, the app loses one at Read Committed only', () => {
    const qty = (sc: Scenario, iso: Isolation) => committedRows(finish(sc, iso).s)[0]?.qty
    for (const iso of LEVELS) expect(qty('sql', iso)).toBe(8)
    expect(LEVELS.map((iso) => qty('app', iso))).toEqual([9, 8, 8])
  })

  test('write skew passes at Repeatable Read and is stopped at Serializable', () => {
    expect(LEVELS.map((iso) => committedRows(finish('featured', iso).s).length)).toEqual([3, 3, 2])
  })

  test('a writer waits for the other one, then follows it or fails', () => {
    const wait = [e('select', 'A'), e('write', 'B'), e('write', 'A')]
    expect(after('sql', 'read-committed', ...wait).sessions.A.status).toBe('waiting')
    const done = after('sql', 'read-committed', ...wait, e('commit', 'B'))
    expect(done.versions.at(-1)?.qty).toBe(8)
    expect(after('sql', 'repeatable-read', ...wait, e('commit', 'B')).sessions.A.status).toBe(
      'failed',
    )
    const undone = after('sql', 'repeatable-read', ...wait, e('rollback', 'B'))
    expect(undone.versions.at(-1)?.qty).toBe(9)
  })

  // Whatever the order: one committed version per row, one read per snapshot above Read
  // Committed, no lost sale unless the app wrote an old number at Read Committed, and no
  // broken rule at Serializable.
  test.each(SCENARIOS.flatMap((sc) => LEVELS.map((iso) => [sc, iso] as const)))(
    'holds for every order of statements: %s at %s',
    (scenario, iso) => {
      const m = mvcc(scenario, iso)
      const events = (['A', 'B'] as const).flatMap((n) =>
        (['select', 'write', 'commit', 'rollback'] as const).map((t) => e(t, n)),
      )
      const failures: string[] = []
      const visit = (h: History<MvccState, MvccEvent>, depth: number) => {
        const s = stateOf(m, h)
        const rows = committedRows(s)
        const sold = (['A', 'B'] as const).filter((n) => s.sessions[n].done).length
        const ok =
          scenario === 'featured'
            ? iso !== 'serializable' || rows.length <= 2
            : rows.length === 1 &&
              (rows[0]?.qty === 10 - sold || (scenario === 'app' && iso === 'read-committed'))
        if (!ok) failures.push(h.map((x) => JSON.stringify(x.event)).join(' '))
        if (depth === 0) return
        for (const ev of events) {
          // One sale per session is enough.
          if ('by' in ev && s.sessions[ev.by].done) continue
          const longer = send(m, h, ev)
          if (longer === h) continue
          const now = stateOf(m, longer)
          if (ev.type === 'select' && 'by' in ev && iso !== 'read-committed') {
            const [was, is] = [s.sessions[ev.by], now.sessions[ev.by]]
            if (was.status === 'open' && was.read !== null && !was.wrote && was.read !== is.read)
              failures.push(`changed read: ${h.map((x) => JSON.stringify(x.event)).join(' ')}`)
          }
          visit(longer, depth - 1)
        }
      }
      visit([], 6)
      expect(failures).toEqual([])
    },
  )

  test('the predicted answer is one of the options, and Forward ends after any start', () => {
    for (const sc of SCENARIOS)
      for (const iso of LEVELS)
        for (const first of [
          [],
          [e('select', 'B')],
          [e('select', 'A'), e('commit', 'A')],
          [e('write', 'A')],
        ]) {
          const m = mvcc(sc, iso)
          if (
            first.some(
              (_, i) => send(m, run(m, first.slice(0, i)), first[i] as MvccEvent).length !== i + 1,
            )
          )
            continue
          const { h } = finish(sc, iso, first)
          for (const { state } of h)
            if (state.question) expect(state.question.options).toContain(state.question.answer)
        }
  })

  test('code fits the panel', () => {
    const lines = [
      ...SCENARIOS.flatMap((sc) => LEVELS.flatMap((iso) => code(sc, iso))),
      ...Object.values(FIXES).flatMap((f) => f.lines),
    ]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('pg-mvcc-snapshots visual', () => {
  test('the guided run judges versions, asks, and shows the new snapshot', async () => {
    const { container } = render(<PgMvccSnapshots />)
    const forward = button('Forward')
    const step = (times: number) => {
      for (let i = 0; i < times; i++) fireEvent.click(forward)
    }
    step(4)
    expect(screen.getByText(/xmax 801 is in the running list/)).toBeInTheDocument()
    step(2)
    expect(forward).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: 'qty = 9' }))
    click('Lock in')
    step(1)
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
    step(10)
    expect(readout('qty committed, started at 10')).toBe('8')
  })

  test('Repeatable Read turns the same steps into error 40001', () => {
    render(<PgMvccSnapshots />)
    fireEvent.click(screen.getByRole('radio', { name: 'Repeatable Read' }))
    for (const name of ['A: SELECT', 'B: UPDATE', 'B: COMMIT', 'A: UPDATE']) click(name)
    expect(place('Session A').getByText('error 40001')).toBeInTheDocument()
    expect(button('A: COMMIT')).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('small views for the Learn steps', () => {
  test.each([
    ['pg-row-versions', PgRowVersions],
    ['pg-snapshot-judge', PgSnapshotJudge],
    ['pg-isolation-levels', PgIsolationLevels],
    ['pg-write-skew', PgWriteSkew],
    ['pg-lost-update', PgLostUpdate],
    ['pg-long-transactions', PgLongTransactions],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('versions: the reader sees the new version only after the commit', () => {
    render(<PgRowVersions />)
    click('UPDATE')
    expect(screen.getByText(/qty 10, from v1/)).toBeInTheDocument()
    click('COMMIT')
    expect(screen.getByText(/qty 9, from v2/)).toBeInTheDocument()
    click('DELETE')
    click('COMMIT')
    expect(screen.getByText(/no row, without waiting/)).toBeInTheDocument()
  })

  test('judge: running or later transactions do not count, whatever they did since', () => {
    expect(verdict('790', 'none').visible).toBe(true)
    expect(verdict('801', 'none').visible).toBe(false)
    expect(verdict('804', '801').visible).toBe(true)
    expect(verdict('790', '804').visible).toBe(false)
    expect(verdict('806', 'none').visible).toBe(false)
  })

  test('isolation: only Read Committed sees the sale', () => {
    render(<PgIsolationLevels />)
    for (const name of ['Someone sells a unit', 'A: SELECT again', 'B: SELECT again']) click(name)
    expect(place('Session A').getByText('read qty 9')).toBeInTheDocument()
    expect(place('Session B').getByText('read qty 10')).toBeInTheDocument()
  })

  test('write skew: the second commit passes or fails with the level', () => {
    render(<PgWriteSkew />)
    click('A: COMMIT')
    click('B: COMMIT')
    expect(readout('featured products committed, 2 allowed')).toBe('3')
    fireEvent.click(screen.getByRole('radio', { name: 'Serializable' }))
    click('B: COMMIT')
    click('A: COMMIT')
    expect(readout('featured products committed, 2 allowed')).toBe('2')
    expect(place('Session A').getByText('error 40001')).toBeInTheDocument()
  })

  // Every way to interleave the two sessions.
  test('lost update: some orders lose a sale with the app number, none with the fixes', () => {
    const results = (fix: Fix) => {
      const m = mvcc(fix === 'atomic' ? 'sql' : 'app', 'read-committed')
      const ends = new Set<number>()
      const visit = (h: History<MvccState, MvccEvent>) => {
        const s = stateOf(m, h)
        if (s.sessions.A.done && s.sessions.B.done) {
          ends.add(committedRows(s)[0]?.qty ?? -1)
          return
        }
        for (const n of ['A', 'B'] as const) {
          const longer = send(m, h, nextStatement(s, n, fix).event)
          if (longer !== h) visit(longer)
        }
      }
      visit([])
      return [...ends].sort()
    }
    expect([results('app'), results('atomic'), results('lock')]).toEqual([[8, 9], [8], [8]])
  })

  test('long transactions: time does not move the horizon, ending the oldest does', () => {
    const events = [{ type: 'hour' }, { type: 'end' }] as const
    const s = stateOf(activity, run(activity, events))
    expect(horizonOf(s)).toBe(3_600_000)
    expect(horizonOf(stateOf(activity, run(activity, events.slice(0, 1))))).toBe(1_600_000)
  })
})
