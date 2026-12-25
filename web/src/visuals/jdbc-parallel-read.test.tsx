import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import JdbcParallelRead, {
  DriverDirection,
  OneConnection,
  PageLoop,
  StrideRanges,
} from './jdbc-parallel-read'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  MACHINE,
  ranges,
  share,
  TOTAL,
  type Bounds,
  type Parts,
  type ReadEvent,
} from './models/jdbc-parallel-read'

const after = (...events: ReadEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const set = (parts: Parts, bounds: Bounds): ReadEvent => ({ type: 'set', parts, bounds })
const PARTS: readonly Parts[] = [1, 4, 8, 16]

/** Runs a read to its end with these options. */
function finish(parts: Parts, bounds: Bounds, drop = false) {
  const first = parts === 4 && bounds === 'match' ? [] : [set(parts, bounds)]
  let history = run(MACHINE, [...first, { type: 'cut' }, { type: 'connect' }])
  if (drop) history = send(MACHINE, history, { type: 'drop' })
  for (let i = 0; i < 20 && stateOf(MACHINE, history).s.stage !== 'done'; i++)
    history = send(MACHINE, history, { type: 'wait' })
  return stateOf(MACHINE, history).s
}

describe('jdbc-parallel-read model', () => {
  // The boundaries Spark's own columnPartition gives for 0..1000 in 4 parts.
  test('ranges follow Spark', () => {
    expect(ranges(0, 1000, 4, 999).map((r) => r.where)).toEqual([
      'order_id < 250 or order_id is null',
      'order_id >= 250 AND order_id < 500',
      'order_id >= 500 AND order_id < 750',
      'order_id >= 750',
    ])
    // 1..1,000,000: stride 249,999, and the first boundary moves by 2.
    expect(ranges(1, TOTAL, 4, TOTAL)[0]?.where).toBe('order_id < 250002 or order_id is null')
  })

  test('every id is read exactly once, whatever the bounds', () => {
    for (const upper of [100, 999, 100_000, TOTAL, 5 * TOTAL])
      for (const n of [1, 2, 3, 7, 16]) {
        const list = ranges(1, upper, n, TOTAL)
        expect(list[0]?.from).toBe(1)
        expect(list.at(-1)?.to).toBe(TOTAL + 1)
        for (const [i, r] of list.entries()) if (i > 0) expect(r.from).toBe(list[i - 1]?.to)
      }
  })

  test('more connections stop helping, and then hurt the app', () => {
    const seconds = PARTS.map((n) => Math.round(finish(n, 'match').seconds))
    expect(seconds).toEqual([100, 25, 16, 14])
    expect(PARTS.map(share).map((x) => Math.round(x * 100))).toEqual([100, 100, 80, 44])
  })

  test('narrow bounds leave one long query; a closed connection costs a new start', () => {
    const narrow = finish(4, 'narrow')
    expect(narrow.seconds).toBeGreaterThan(90)
    expect(narrow.queries.reduce((n, q) => n + q.read, 0)).toBe(TOTAL)
    expect(finish(4, 'match', true).seconds).toBeGreaterThan(finish(4, 'match').seconds)
  })

  test('Forward asks once and reads all rows', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.stage).toBe('done')
    for (const n of PARTS)
      for (const line of code({ ...after(), parts: n }).lines)
        expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('jdbc-parallel-read visual', () => {
  test('bounds that do not fit the ids', async () => {
    const user = userEvent.setup()
    const { container } = render(<JdbcParallelRead />)
    await user.click(radio('100,000'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    await user.click(radio('All of them, at about the same time'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('Result: All except the last one')
    expect(readout('of the rows in the biggest query')).toBe('93%')
    expect(place('Source database').getByText('1 connection from Spark')).toBeInTheDocument()
    await user.click(radio('16'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(place('Source database').getByText('overloaded')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('one task, however many cores', async () => {
    const user = userEvent.setup()
    const { container } = render(<OneConnection />)
    await user.click(radio('16'))
    expect(screen.getByText('1 of 16 cores busy')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the slider writes the WHERE clauses', async () => {
    const { container } = render(<StrideRanges />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } })
    expect(screen.getByText(/WHERE order_id >= 800$/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the loop ends when there is no next link', async () => {
    const user = userEvent.setup()
    const { container } = render(<PageLoop />)
    await user.click(button('Get the next page'))
    await user.click(button('The API says: too many requests'))
    expect(screen.getByText('page-0000.json')).toBeInTheDocument()
    // The loop keeps no place: a rerun starts at the first URL and writes page-0000 again.
    expect(screen.getByText('url = .../tickets, page 0')).toBeInTheDocument()
    await user.click(button('Get the next page'))
    expect(screen.queryByText('page-0001.json')).not.toBeInTheDocument()
    expect(screen.getByText(/over the file of the first try/)).toBeInTheDocument()
    await user.click(button('Get the next page'))
    await user.click(button('Get the next page'))
    expect(screen.getByText('url = None')).toBeInTheDocument()
    expect(screen.getByText('API calls so far: 5')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the client needs the driver', async () => {
    const user = userEvent.setup()
    const { container } = render(<DriverDirection />)
    await user.click(radio('A Java service asks for sales totals'))
    expect(screen.getByText('the Databricks JDBC driver')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
