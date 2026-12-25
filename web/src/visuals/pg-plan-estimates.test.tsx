import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf } from './kit/sim'
import {
  ANALYZE_THRESHOLD,
  CODE,
  estimateRows,
  machine,
  type PlanEvent,
} from './models/pg-plan-estimates'
import {
  EXPLAIN,
  geoEstimate,
  hashNode,
  merchantEstimate,
  merchantRows,
  NODES,
  ownMs,
  sortNode,
  totalMs,
} from './models/pg-plan-views'
import {
  cheapest,
  hashJoinCost,
  lookupCost,
  mergeJoinCost,
  nestedLoopCost,
  scanCosts,
} from './models/pg-planner-cost'
import PgPlanEstimates, {
  PgEstimateErrors,
  PgExplainLoops,
  PgExtendedStats,
  PgJoinCosts,
  PgStatsTarget,
  PgWorkMem,
} from './pg-plan-estimates'
import { registry } from './registry'

const Q: PlanEvent = { type: 'query' }
const FIX: PlanEvent = { type: 'fix' }
const UNDO: PlanEvent = { type: 'undo' }
const ANALYZE: PlanEvent = { type: 'analyze' }
const AUTO: PlanEvent = { type: 'autovacuum' }
const after = (...events: PlanEvent[]) => stateOf(machine, run(machine, events))

describe('planner costs', () => {
  test('a question that was not answered is dropped when the plan is chosen', () => {
    const s = stateOf(machine, run(machine, [FIX, Q, Q, Q, ANALYZE, Q, Q]))
    expect(s.query?.join).toBe('Hash Join')
    expect(s.question).toBeNull()
  })

  test('one index lookup costs 8.45, as EXPLAIN prints it', () => {
    expect(lookupCost(1)).toBeCloseTo(8.45, 2)
  })

  test('the cheapest scan moves from index to bitmap to sequential as more rows match', () => {
    const best = [1, 200_000, 18_000_000].map((n) => cheapest(scanCosts(n)))
    expect(best).toEqual(['Index Scan', 'Bitmap Heap Scan', 'Seq Scan'])
    expect(cheapest(scanCosts(200_000, 4, 1))).toBe('Index Scan')
  })

  test('each join has inputs where it is cheapest', () => {
    const best = (n: number, sorted = false) =>
      cheapest({ nl: nestedLoopCost(n), hash: hashJoinCost(n), merge: mergeJoinCost(n, sorted) })
    expect([best(1000), best(1_000_000), best(10_000_000, true)]).toEqual(['nl', 'hash', 'merge'])
    expect(nestedLoopCost(100, false)).toBeGreaterThan(hashJoinCost(100))
  })
})

describe('pg-plan-estimates model', () => {
  test('the plan follows the statistics, not the table', () => {
    const stale = after(FIX, Q, Q, Q).runs[0]
    expect(stale).toMatchObject({ estimate: 2_000, actual: 2_000_000, join: 'Nested Loop' })
    expect(stale?.seconds).toBeCloseTo(140, 0)
    const fresh = after(FIX, ANALYZE, Q, Q, Q).runs[0]
    expect(fresh).toMatchObject({ estimate: 1_950_000, join: 'Hash Join' })
    expect(fresh?.seconds).toBeCloseTo(11, 0)
  })

  test('it also breaks the other way: many rows expected, few found', () => {
    const run = after(FIX, ANALYZE, UNDO, Q, Q, Q).runs[0]
    expect(run).toMatchObject({ actual: 2_000, join: 'Hash Join' })
    expect(run?.seconds).toBeGreaterThan(2.1)
  })

  test('autovacuum analyzes only above its threshold', () => {
    const skipped = after(FIX, AUTO)
    expect(skipped.modified).toBeLessThan(ANALYZE_THRESHOLD)
    expect(estimateRows(skipped)).toBe(2_000)
    expect(after(FIX, UNDO, AUTO).modified).toBe(0)
  })

  test('the predicted answer is the join chosen, and Forward ends from anywhere', () => {
    for (const first of [[], [FIX], [FIX, ANALYZE], [FIX, ANALYZE, UNDO], [Q, Q]]) {
      let h = run(machine, first as PlanEvent[])
      for (let i = 0; i < 40; i++) {
        const s = stateOf(machine, h)
        h = send(machine, h, machine.next(s) ?? { type: 'predict', value: null })
        const now = stateOf(machine, h)
        if (now.question?.revealed && !s.question?.revealed)
          expect(now.question.answer).toBe(now.query?.join)
      }
      const end = stateOf(machine, h)
      expect(machine.next(end)).toBeNull()
      expect(end.modified).toBe(0)
      expect(h.length).toBeLessThan(30)
    }
  })

  test('code fits the panel', () => {
    for (const line of [...CODE, ...EXPLAIN]) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const readout = (label: string | RegExp) =>
  screen.getByText(label, { selector: '.readout__label' }).previousElementSibling?.textContent

test('pg-plan-estimates: the guided run asks, runs the wrong join, then the right one', async () => {
  const { container } = render(<PgPlanEstimates />)
  const forward = button('Forward')
  const step = (times: number) => {
    for (let i = 0; i < times; i++) fireEvent.click(forward)
  }
  step(5)
  expect(forward).toHaveAttribute('aria-disabled', 'true')
  expect(await seriousViolations(container)).toEqual([])
  fireEvent.click(screen.getByRole('radio', { name: 'Hash Join' }))
  click('Lock in')
  step(2)
  expect(screen.getByRole('status')).toHaveTextContent('You said: Hash Join. Result: Nested Loop.')
  expect(screen.getByText('estimate far off')).toBeInTheDocument()
  step(20)
  expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(
    ['2,000', 'Nested Loop', '2 s', '2,000', 'Nested Loop', '140 s'].concat([
      '1,950,000',
      'Hash Join',
      '11 s',
    ]),
  )
})

describe('small views for the Learn steps', () => {
  test.each([
    ['pg-explain-loops', PgExplainLoops],
    ['pg-stats-target', PgStatsTarget],
    ['pg-estimate-errors', PgEstimateErrors],
    ['pg-join-costs', PgJoinCosts],
    ['pg-extended-stats', PgExtendedStats],
    ['pg-work-mem', PgWorkMem],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('explain: total time is per loop times loops, and own time leaves children out', () => {
    expect(totalMs('customers')).toBe(NODES.customers.time * NODES.customers.loops)
    expect(ownMs('join')).toBe(3_000)
    render(<PgExplainLoops />)
    fireEvent.click(screen.getByRole('radio', { name: 'Index Scan' }))
    expect(readout('whole time: time × loops')).toBe('22 s')
  })

  test('target: a merchant outside the list gets the average, inside it the real number', () => {
    expect(merchantEstimate(300, 100).rows).toBeLessThan(merchantRows(300) / 3)
    expect(merchantEstimate(300, 1000)).toEqual({ rows: merchantRows(300), listed: true })
  })

  test('errors: the walk ends at the scan, and ANALYZE corrects every node', () => {
    render(<PgEstimateErrors />)
    click('Check the node below')
    click('Check the node below')
    expect(button('Check the node below')).toHaveAttribute('aria-disabled', 'true')
    click('ANALYZE payments')
    expect(screen.getAllByText('about right')).toHaveLength(3)
  })

  test('extended statistics help only after ANALYZE', () => {
    expect([geoEstimate(false), geoEstimate(true)]).toEqual([30_000, 300_000])
    render(<PgExtendedStats />)
    click('CREATE STATISTICS')
    click('EXPLAIN')
    expect(screen.getByText(/rows=30,000/)).toBeInTheDocument()
    click('ANALYZE customers')
    click('EXPLAIN')
    expect(screen.getByText(/rows=300,000/)).toBeInTheDocument()
  })

  test('work_mem: batches are a power of two, and both nodes fit in the end', () => {
    expect(hashNode(4).lines[0]).toBe('Hash  Batches: 64')
    expect(hashNode(256).spills).toBe(false)
    expect([sortNode(1024).spills, sortNode(2048).spills]).toEqual([true, false])
  })
})
