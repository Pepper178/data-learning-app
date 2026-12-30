import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import type { Machine } from './kit/sim'
import type { Asked, PredictEvent } from './models/predict-once'
import * as M from './models/python-sims'
import * as V from './models/python-views'
import * as Sims from './python-sims'
import * as Views from './python-views'

/** The state after the learner skips the question. */
const skipped = <S, E>(m: Machine<Asked<S>, E | PredictEvent>) =>
  m.step(m.initial, { type: 'predict', value: null })?.state ?? m.initial
const events = <T extends string>(...types: T[]) => types.map((type) => ({ type }))

// The expected results are the output of Python 3.14 for the same code.
describe('the results match Python', () => {
  test('looks in a list and in a dict', () => {
    expect(M.allLooks).toEqual({ list: 10, dict: 7 })
    for (const how of M.LOOKUPS)
      expect(toEnd(M.JOINS[how], skipped(M.JOINS[how])).s).toMatchObject({
        order: 3,
        looks: M.allLooks[how],
      })
  })

  test('only batch=[] remembers, and only batch=() leaves mine alone', () => {
    for (const kind of M.DEFAULT_IDS)
      for (const s of reachable(M.CALLS[kind], events('plain', 'mine'))) {
        if (kind !== 'list') expect(s.kept).toEqual([])
        if (kind === 'copy') expect(s.mine).toEqual([])
      }
    expect(toEnd(M.CALLS.list, M.CALLS.list.initial)).toMatchObject({ kept: ['a', 'b', 'd'] })
  })

  test('what a format keeps', () => {
    expect(M.FORMATS.map(M.unchanged)).toEqual([1, 3, 4])
  })

  test('lists and generators give the same total', () => {
    const ends = M.PIPES.map((p) => toEnd(M.PIPE_RUNS[p], M.PIPE_RUNS[p].initial))
    expect(ends.map((s) => [s.total, s.most])).toEqual([
      [50, 6],
      [50, 1],
    ])
  })

  test('blocks read', () => {
    const read = (filter: boolean, select: boolean) =>
      M.blocksRead('lazy', { filter, select, ran: true })
    expect([read(false, false), read(true, false), read(false, true), read(true, true)]).toEqual([
      24, 6, 8, 2,
    ])
    expect(M.blocksRead('eager', { filter: true, select: true, ran: true })).toBe(24)
  })

  test('computing gains only from processes', () => {
    expect(M.LANE_IDS.map((l) => M.laneSeconds('compute', l))).toEqual([4, 4, 1, 4])
    expect(M.LANE_IDS.map((l) => M.laneSeconds('wait', l))).toEqual([4, 1, 1, 1])
    for (const work of ['wait', 'compute'] as const)
      for (const lane of M.LANE_IDS)
        for (const i of [0, 1, 2, 3])
          expect(M.progress(work, lane, i, M.laneSeconds(work, lane))).toBe(100)
  })
})

describe('machines', () => {
  test('a closed batch never grows', () => {
    const all = events('orders', 'clicks', 'close', 'count', 'zero')
    for (const s of reachable(M.BATCHES, all)) {
      if (!s.closed) continue
      const after = M.BATCHES.step(s, { type: 'orders' })?.state
      expect(after).toMatchObject({ orders: s.orders, error: 'RuntimeError: batch is closed' })
    }
    expect(toEnd(M.BATCHES, M.BATCHES.initial).tried).toHaveLength(5)
  })

  test('classes: pairs against parts', () => {
    const full = { sources: 3, sinks: 3, added: 0 }
    expect(M.classNames('inherit', full)).toHaveLength(9)
    expect(M.classNames('compose', full)).toHaveLength(7)
  })

  test('retries', () => {
    const end = (fault: M.Fault, limit: number) => {
      const m = M.retryMachine(fault, limit)
      const s = toEnd(m, m.initial)
      expect(M.retryRows(fault, s)).toHaveLength(s.tries)
      return [s.tries, s.waited, s.result]
    }
    expect(end('short', 2)).toEqual([2, 1, 'failed'])
    expect(end('short', 4)).toEqual([3, 3, 'ok'])
    expect(end('down', 4)).toEqual([4, 7, 'failed'])
    expect(end('password', 4)).toEqual([1, 0, 'failed'])
  })

  test('a cursor never doubles or misses; an offset does both', () => {
    const all = events('page', 'add', 'delete')
    const cursor = reachable(M.PAGES.cursor, all)
    expect(cursor.every((s) => M.doubled(s) === 0 && M.missed(s) === 0)).toBe(true)
    const offset = reachable(M.PAGES.offset, all)
    expect(offset.some((s) => M.doubled(s) > 0)).toBe(true)
    expect(offset.some((s) => M.missed(s) > 0)).toBe(true)
  })

  test('ways to write', () => {
    const two = (way: M.Way) => M.afterRun(way, M.afterRun(way, [], 2), 3).length
    expect([...M.LOAD_WAYS, ...M.FILE_WAYS].map(two)).toEqual([5, 3, 3, 5, 3, 3])
    // One transaction and the rename never show a half day.
    for (const way of ['transaction', 'rename'] as const)
      for (const { s } of reachable(M.RUNS[way], events('run', 'crash')))
        expect([0, 3]).toContain(s.rows.length)
  })

  test('every question has its answer among the options', () => {
    const machines = [
      ...Object.values(M.JOINS),
      ...Object.values(M.PARTS),
      ...M.LANE_IDS.flatMap((l) => [M.laneMachine('wait', l), M.laneMachine('compute', l)]),
    ]
    for (const { initial } of machines)
      expect(initial.question?.options).toContain(initial.question?.answer)
    for (const m of Object.values(M.TRIPS)) {
      const q = m.step(m.initial, { type: 'go' })?.state.question
      expect(q?.options).toContain(q?.answer)
    }
    for (const m of Object.values(M.RUNS)) {
      const q = m.step(m.initial, { type: 'crash' })?.state.question
      expect(q?.options).toContain(q?.answer)
    }
  })

  test('code fits on a phone', () => {
    const cases = [
      ...(['name', 'copy'] as const).map(V.sharedList),
      ...(['run', 'import', 'unguarded'] as const).map(V.mainGuard),
      ...(['class', 'init'] as const).map(V.classAttribute),
      ...(['read', 'describe', 'close'] as const).map(V.methodLookup),
      ...(['right', 'mojibake', 'error', 'bom'] as const).map(V.encodingPairs),
      ...(['split', 'csv'] as const).map(V.csvQuotes),
      ...(['list', 'generator'] as const).map(V.usedGenerator),
      ...(['good', 'bad'] as const).map(V.tryOrder),
      ...(['200', '404', '429', '503'] as const).map(V.statusAction),
      ...(['ana', 'obrien', 'attack'] as const).map(V.sqlValues),
      ...(['pandas', 'polars', 'sql'] as const).map(V.missingKeys),
      ...(['async', 'blocking'] as const).map(V.blockingCall),
      ...(['1', '2', '3'] as const).map(V.runAgain),
    ]
    const lines = [
      ...cases.flatMap((c) => c.code),
      ...Object.values(M.WAYS).flatMap((w) => w.code),
      ...Object.values(M.DEFAULTS).flatMap((d) => d.code),
      ...Object.values(M.FORMAT_CODE).flat(),
    ]
    expect(lines.filter((l) => l.length > 35)).toEqual([])
    for (const c of cases)
      for (const t of c.tables) for (const r of t.rows) expect(r.cells).toHaveLength(t.cols.length)
  })
})

describe('screens', () => {
  test('the second call without a list returns two rows', () => {
    render(<Sims.PyDefaultArgument />)
    const call = screen.getByRole('button', { name: 'add(row)' })
    fireEvent.click(call)
    fireEvent.click(call)
    expect(screen.getAllByText(/got 2 rows/).length).toBeGreaterThan(0)
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        {[...Object.values(Sims), ...Object.values(Views)].map((View, i) => (
          <View key={i} />
        ))}
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
