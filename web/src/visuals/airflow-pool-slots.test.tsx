import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowPoolSlots, {
  AirflowExecutorPlace,
  AirflowLowestLimit,
  AirflowPoolTurns,
  AirflowPriorityWeights,
} from './airflow-pool-slots'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { weights } from './models/airflow-limit-views'
import {
  code,
  DEFAULTS,
  financeDone,
  finished,
  heldBy,
  inPool,
  RUNS,
  slotMachine,
  total,
  waitingOf,
  type Limits,
  type SlotEvent,
} from './models/airflow-pool-slots'

const LIMITS: Limits[] = [3, 6].flatMap((pool) =>
  [2, 4].flatMap((maxActiveTasks) =>
    [1, 2].flatMap((maxActiveRuns) =>
      [4, 8].flatMap((parallelism) =>
        [1, 10].map((weight) => ({ pool, maxActiveTasks, maxActiveRuns, parallelism, weight })),
      ),
    ),
  ),
)
const EVENTS: SlotEvent[] = (['tick', 'hang', 'timeout'] as const).map((type) => ({ type }))
const SKIP = { type: 'predict', value: null } as const
const end = (l: Limits) => {
  const machine = slotMachine(l)
  return toEnd(machine, machine.initial, SKIP).s
}

describe('model', () => {
  test('no limit is ever passed, and a task waits only when a limit is full', () => {
    for (const l of LIMITS)
      for (const { s } of reachable(slotMachine(l), EVENTS)) {
        expect(total(s)).toBeLessThanOrEqual(l.parallelism)
        expect(inPool(s)).toBeLessThanOrEqual(l.pool)
        for (const r of RUNS) {
          expect(s.running[r.id]).toBeLessThanOrEqual(l.maxActiveTasks)
          expect(waitingOf(s, r.id)).toBeGreaterThanOrEqual(0)
          if (s.history.length > 0 && waitingOf(s, r.id) > 0)
            expect(heldBy(l, s, r.id).length).toBeGreaterThan(0)
        }
        if (l.maxActiveRuns === 1 && s.running.orders2 > 0)
          expect(s.done.orders1).toBe(RUNS[0].tasks)
      }
  })

  test('Forward finishes every task under every combination of limits', () => {
    for (const l of LIMITS) expect(finished(end(l))).toBe(true)
  })

  test('Forward finishes every task after any hang', () => {
    for (const l of LIMITS) {
      const machine = slotMachine(l)
      const ends = new Map<string, boolean>()
      for (const state of reachable(machine, EVENTS)) {
        const last = toEnd(machine, state, SKIP).s
        ends.set(JSON.stringify(last), finished(last))
      }
      expect([...ends.values()].every(Boolean)).toBe(true)
    }
  })

  test('priority brings finance_close to the front', () => {
    expect(financeDone(end({ ...DEFAULTS, weight: 10 }))).toBe(10)
    expect(financeDone(end(DEFAULTS))).toBeGreaterThan(10)
  })

  test('weights add up along the chain', () => {
    const totals = (...args: Parameters<typeof weights>) => weights(...args).map((w) => w.total)
    expect(totals('downstream', 1)).toEqual([4, 3, 2, 1, 1])
    expect(totals('downstream', 10)).toEqual([13, 12, 11, 10, 1])
    expect(totals('upstream', 1)).toEqual([1, 2, 3, 4, 1])
    expect(totals('absolute', 10)).toEqual([1, 1, 1, 10, 1])
  })

  test('code fits 34 columns', () => {
    for (const line of LIMITS.flatMap(code)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const click = async (...names: string[]) => {
  for (const name of names) await userEvent.click(screen.getByRole('button', { name }))
}
const place = (name: string) => within(screen.getByRole('region', { name }))
const group = (name: string) => within(screen.getByRole('group', { name }))

test('the pool holds finance_close back until its priority is raised', async () => {
  const { container } = render(<AirflowPoolSlots />)
  await userEvent.click(screen.getByRole('radio', { name: 'Both' }))
  await click('Lock in', 'Forward')
  expect(screen.getByText(/You said: Both/)).toBeInTheDocument()
  expect(place('Limits the scheduler checks').getAllByText('3 of 3, full')).toHaveLength(1)
  expect(await seriousViolations(container)).toEqual([])
  await userEvent.click(group('priority_weight of finance').getByRole('radio', { name: '10' }))
  await click('Skip', 'Forward', 'Forward')
  expect(screen.getByText('10 min')).toBeInTheDocument()
})

test('a hanging task keeps its slots until its timeout', async () => {
  render(<AirflowPoolSlots />)
  await click('Skip', 'Forward', 'A task of orders_load hangs', 'Forward')
  expect(place('Running tasks').getByText(/hangs/)).toBeInTheDocument()
  expect(screen.getByText('run not created yet')).toBeInTheDocument()
  await click('Its timeout ends it', 'Forward')
  expect(screen.queryByText('run not created yet')).not.toBeInTheDocument()
})

describe('small views', () => {
  test('a pod needs time to start', async () => {
    render(<AirflowExecutorPlace />)
    await userEvent.click(screen.getByRole('radio', { name: 'KubernetesExecutor' }))
    expect(screen.getByText('15 s to start, 10 s to run')).toBeInTheDocument()
  })

  test('raising a limit helps only when it is the full one', async () => {
    render(<AirflowLowestLimit />)
    await click('parallelism to 64')
    expect(screen.getByText(/still only 6 tasks run/)).toBeInTheDocument()
    await click('Pool to 20')
    expect(place('Limits').getByText(/10 of 10, full/)).toBeInTheDocument()
    await click('max_active_tasks to 30')
    expect(place('Limits').getByText(/20 of 20, full/)).toBeInTheDocument()
  })

  test('a heavy task waits for two free slots while a light one passes', async () => {
    render(<AirflowPoolTurns />)
    await click('Start the next task', 'Start the next task', 'Start the next task')
    expect(place('Pool partner_api').getByText('sync_orders')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start the next task' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await click('The oldest task ends', 'The oldest task ends', 'Start the next task')
    expect(place('Pool partner_api').getByText('full_export')).toBeInTheDocument()
  })

  test('a heavy last task lifts the whole chain', async () => {
    const { container } = render(<AirflowPriorityWeights />)
    await click('priority_weight=10 on report')
    expect(screen.getByRole('row', { name: /extract 1 13 ▶ first/ })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    await userEvent.click(screen.getByRole('radio', { name: 'absolute' }))
    await click('priority_weight=10 on report')
    expect(screen.queryByText('▶ first')).not.toBeInTheDocument()
    expect(screen.getAllByText('equal')).toHaveLength(5)
  })
})
