import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  calls,
  CHANGE_IDS,
  CONDITION_IDS,
  dayZone,
  FILTERS,
  FRAME_IDS,
  frameSum,
  JOBS,
  JSONS,
  kept,
  orderCount,
  revenue,
  SALES,
  STEPS,
  stepsCode,
  stepsTable,
  TESTS,
  testTables,
  TOOLBOX,
  TOOLS,
  whenOrder,
  WINDOWS,
  FLATTENS,
  type StepsEvent,
  type ToolEvent,
} from './models/spark-python'
import * as See from './spark-python'
import * as Parts from './spark-python-parts'

// The expected numbers below are the output of Spark 4.3.0 for the same data.
describe('the numbers match Spark', () => {
  test('filters with NULL', () => {
    expect(CONDITION_IDS.map(kept)).toEqual([1, 2, 1, 2, 0])
  })

  test('window frames', () => {
    const totals = FRAME_IDS.map((f) => SALES.map((_, i) => frameSum(f, i)))
    expect(totals).toEqual([
      [10, 70, 70, 75],
      [10, 40, 70, 75],
      [10, 40, 60, 35],
      [75, 75, 75, 75],
    ])
  })

  test('explode repeats totals and loses empty orders', () => {
    expect(FLATTENS.map((f) => [revenue(f), orderCount(f)])).toEqual([
      [120, 2],
      [130, 3],
      [80, 3],
    ])
  })

  test('small ones', () => {
    expect([calls('builtin'), calls('udf'), calls('pandas')]).toEqual([0, 25_000, 3])
    expect(whenOrder('150').tables[0]?.rows.map((r) => r.cells[1])).toEqual(['big', 'medium'])
    expect(dayZone('Asia/Ho_Chi_Minh').tables[0]?.rows[0]?.cells[1]).toBe('2026-03-02')
  })
})

describe('machines', () => {
  test('no job runs before show, and a dropped column cannot be used', () => {
    const events: StepsEvent[] = [
      { type: 'filter' },
      { type: 'tax' },
      { type: 'drop' },
      { type: 'show' },
    ]
    for (const s of reachable(STEPS, events)) {
      if (s.shown) expect(s.jobs).toBeGreaterThan(0)
      if (s.ops.includes('drop') && s.ops.includes('tax'))
        expect(s.ops.indexOf('tax')).toBeLessThan(s.ops.indexOf('drop'))
      const t = stepsTable(s)
      for (const r of t.rows) expect(r.cells).toHaveLength(t.cols.length)
      for (const line of stepsCode(s)) expect(line.length).toBeLessThanOrEqual(35)
    }
    expect(toEnd(STEPS, STEPS.initial)).toMatchObject({ jobs: 1, shown: true })
  })

  test('Forward solves all jobs, and each job has one best tool', () => {
    for (const j of JOBS) expect(TOOLS.filter((t) => j.answers[t][0] === 'best')).toEqual([j.best])
    const events: ToolEvent[] = [
      ...TOOLS.map((tool) => ({ type: 'use', tool }) as const),
      { type: 'next' },
    ]
    for (const s of reachable(TOOLBOX, events)) expect(s.solved).toBeLessThanOrEqual(JOBS.length)
    expect(toEnd(TOOLBOX, TOOLBOX.initial).solved).toBe(JOBS.length)
  })

  test('the other runs end', () => {
    for (const f of FRAME_IDS) expect(toEnd(WINDOWS[f], WINDOWS[f].initial).at).toBe(3)
    for (const f of FLATTENS) expect(toEnd(JSONS[f], JSONS[f].initial).stage).toBe(3)
    for (const c of CONDITION_IDS) {
      const { question } = FILTERS[c].initial
      expect(question?.options).toContain(question?.answer)
    }
    for (const c of CHANGE_IDS) {
      expect(testTables(c)).toHaveLength(2)
      expect(TESTS[c].step(TESTS[c].initial, { type: 'run' })?.state.s.ran).toBe(true)
    }
  })
})

describe('screens', () => {
  test('dropping amount and then adding the tax shows the error', () => {
    render(<See.SparkDataframeSteps />)
    fireEvent.click(screen.getByRole('button', { name: 'Drop amount' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add the tax' }))
    expect(screen.getAllByText(/UNRESOLVED_COLUMN/).length).toBeGreaterThan(0)
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        {[...Object.values(See), ...Object.values(Parts)].map((View, i) => (
          <View key={i} />
        ))}
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
