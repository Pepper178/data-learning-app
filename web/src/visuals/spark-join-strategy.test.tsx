import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { send, stateOf, type History } from './kit/sim'
import {
  code,
  cost,
  joined,
  joinMachine,
  mergeMachine,
  orderRows,
  pick,
  placeOf,
  prediction,
  smallRows,
  SORTED_CUSTOMERS,
  SORTED_ORDERS,
  type Hint,
  type JoinConfig,
  type JoinEvent,
  type JoinState,
  type MergeState,
  type Table,
} from './models/spark-join-strategy'
import SparkJoinStrategy, {
  SparkBroadcastJoin,
  SparkDuplicateKeys,
  SparkJoinHints,
  SparkLoopJoin,
  SparkSortMergeWalk,
} from './spark-join-strategy'

const TABLES: Table[] = ['vip_customers', 'active_customers', 'customers']
const HINTS: Hint[] = ['none', 'BROADCAST', 'SHUFFLE_HASH']
const ALL: JoinConfig[] = TABLES.flatMap((table) =>
  HINTS.flatMap((hint) => [true, false].map((duplicate) => ({ table, hint, duplicate }))),
)

const SKIP: JoinEvent = { type: 'predict', value: null }

function end(c: JoinConfig): JoinState {
  const m = joinMachine(c)
  let h: History<JoinState, JoinEvent> = []
  for (;;) {
    const longer = send(m, h, m.next(stateOf(m, h)) ?? SKIP)
    if (longer === h) return stateOf(m, h)
    h = longer
  }
}

describe('spark-join-strategy model', () => {
  test('hint first, then size, then sort-merge', () => {
    expect(pick(5, 'none')).toBe('BroadcastHashJoin')
    expect(pick(11, 'none')).toBe('SortMergeJoin')
    expect(pick(40_960, 'BROADCAST')).toBe('BroadcastHashJoin')
    expect(pick(5, 'SHUFFLE_HASH')).toBe('ShuffledHashJoin')
  })

  test('only a forced broadcast can fail', () => {
    for (const c of ALL)
      expect(end(c).phase).toBe(
        c.hint === 'BROADCAST' && c.table !== 'vip_customers' ? 'failed' : 'done',
      )
  })

  test('after a shuffle equal keys are on one executor, so no pair is missed', () => {
    for (const duplicate of [true, false]) {
      const local = [0, 1].flatMap((e) =>
        orderRows
          .filter((o) => placeOf(o.key) === e)
          .flatMap((o) =>
            smallRows(duplicate).filter((r) => placeOf(r.key) === e && r.key === o.key),
          ),
      )
      expect(local).toHaveLength(joined({ table: 'customers', hint: 'none', duplicate }).length)
    }
  })

  test('orders is shuffled by every join but a broadcast', () => {
    for (const c of ALL) {
      const broadcast = c.hint === 'BROADCAST' || (c.hint === 'none' && c.table === 'vip_customers')
      expect(cost(c).shuffledMb > 0).toBe(!broadcast)
    }
  })

  test('the prediction is an option and the code fits the panel', () => {
    for (const c of ALL) {
      expect(prediction(c).options).toContain(prediction(c).answer)
      for (const line of code(c).lines) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('the merge finds each match in one pass', () => {
    let h: History<MergeState, 'compare'> = []
    for (;;) {
      const longer = send(mergeMachine, h, 'compare')
      if (longer === h) break
      h = longer
    }
    const s = stateOf(mergeMachine, h)
    const keys: readonly number[] = SORTED_CUSTOMERS
    expect(s.matched.map((i) => SORTED_ORDERS[i])).toEqual(
      SORTED_ORDERS.filter((k) => keys.includes(k)),
    )
    expect(s.compared).toBeLessThan(SORTED_ORDERS.length + SORTED_CUSTOMERS.length)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pickRadio = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const caption = () => document.querySelector('.stepper__caption')

describe('spark-join-strategy visual', () => {
  test('broadcast: orders stays, duplicates multiply', async () => {
    const { container } = render(<SparkJoinStrategy />)
    press('c12 is in it twice', 'Forward', 'Forward')
    expect(place('Executor 1: orders').getByText('o3 · c5')).toBeInTheDocument()
    expect(place('Executor 2: hash table').getByText('c1')).toBeInTheDocument()
    pickRadio('4 rows')
    press('Lock in', 'Forward')
    expect(screen.getByRole('status')).toHaveTextContent('You said: 4 rows. Result: 6 rows.')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('40 GB: sort-merge moves both sides; a broadcast hint fails', () => {
    render(<SparkJoinStrategy />)
    pickRadio('customers, 40 GB')
    press('Forward', 'Forward')
    expect(place('Executor 1: sorted rows').getByText('sorted')).toBeInTheDocument()
    pickRadio('BROADCAST')
    press('Forward')
    expect(place('Driver').getByText('too big')).toBeInTheDocument()
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('small views', () => {
  test('spark-broadcast-join', async () => {
    const { container } = render(<SparkBroadcastJoin />)
    expect(button('Send copies')).toHaveAttribute('aria-disabled', 'true')
    press('Driver collects', 'Send copies', 'Look up each order')
    expect(place('Joined rows').getAllByText(/\+/)).toHaveLength(4)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-sort-merge-walk', async () => {
    const { container } = render(<SparkSortMergeWalk />)
    press('Compare the two keys', 'Compare the two keys')
    expect(caption()).toHaveTextContent('c1 is smaller than c5')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-loop-join', async () => {
    const { container } = render(<SparkLoopJoin />)
    expect(caption()).toHaveTextContent('= 12 tests')
    pickRadio('campaign_id = campaign_id')
    expect(caption()).toHaveTextContent('4 lookups')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-join-hints: the hint fails once the table is 5 GB', async () => {
    const { container } = render(<SparkJoinHints />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2' } })
    expect(place('With F.broadcast()').getByText('job fails')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-duplicate-keys', async () => {
    const { container } = render(<SparkDuplicateKeys />)
    press('One more order', 'One more payment', 'One more payment')
    expect(place('Joined on customer_id').getByText('6 rows')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
