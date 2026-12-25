import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import JoinResultExplorer from './join-result-explorer'
import { CrossCount, MatchOrNull, UnionColumns, WhatMoves } from './join-views'
import { run, stateOf } from './kit/sim'
import { code, JOIN, MACHINE, result, START, type JoinEvent } from './models/join-result-explorer'
import { couponJoin, onExecutors, unionRows } from './models/join-views'

const all = (...events: JoinEvent[]) => {
  const s = stateOf(JOIN, run(JOIN, events))
  return result(s, s.orders.length)
}
const EVENTS: JoinEvent[] = [
  { type: 'join', how: 'inner' },
  { type: 'join', how: 'left' },
  { type: 'join', how: 'cross' },
  { type: 'keys', two: true },
  { type: 'keys', two: false },
  { type: 'hint', broadcast: true },
  { type: 'duplicate' },
  { type: 'nulls' },
  { type: 'match' },
]

describe('join-result-explorer model', () => {
  test('duplicates multiply, two keys narrow, NULL matches nothing', () => {
    expect(all()).toHaveLength(3)
    expect(all({ type: 'duplicate' })).toHaveLength(5)
    expect(all({ type: 'duplicate' }, { type: 'keys', two: true })).toHaveLength(3)
    expect(all({ type: 'nulls' })).toHaveLength(3)
    const left = all({ type: 'nulls' }, { type: 'join', how: 'left' })
    expect(left.find((p) => p.order.order === 'o5')?.customer).toBeNull()
    expect(all({ type: 'join', how: 'cross' })).toHaveLength(12)
    expect(all({ type: 'hint', broadcast: true })).toEqual(all())
  })

  test('a left join never loses an order; code fits a phone', () => {
    for (const s of reachable(JOIN, EVENTS)) {
      for (const line of code(s)) expect(line.length).toBeLessThanOrEqual(34)
      const ids = new Set(result(s, s.orders.length).map((p) => p.order.key))
      if (s.type !== 'inner') expect(ids.size).toBe(s.orders.length)
    }
  })

  test('Forward asks once and ends', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.done).toBe(START.orders.length)
  })

  test('small views compute', () => {
    expect(couponJoin('inner')).toHaveLength(2)
    expect(couponJoin('left')).toHaveLength(3)
    expect(unionRows('union')[1]).toEqual(['2', '30', '4'])
    expect(unionRows('unionByName')[1]).toEqual(['2', '4', '30'])
    expect(onExecutors('shuffle')[0]?.orders).toEqual(['o1 VN', 'o4 VN'])
  })
})

describe('join-result-explorer visual', () => {
  test('match the orders, then break it with a duplicate key', async () => {
    const user = userEvent.setup()
    const { container } = render(<JoinResultExplorer />)
    await user.click(radio('3'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(readout('result rows so far')).toBe('3')
    expect(readout('orders with no match')).toBe('1')
    await user.click(button('Add a second c2'))
    expect(readout('result rows so far')).toBe('0')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const user = userEvent.setup()
    for (const View of [MatchOrNull, CrossCount, WhatMoves, UnionColumns]) {
      const view = render(<View />)
      expect(await seriousViolations(view.container)).toEqual([])
      view.unmount()
    }
    render(<UnionColumns />)
    await user.click(radio('unionByName'))
    expect(screen.getByText(/same names/)).toBeInTheDocument()
  })
})
