import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf } from './kit/sim'
import {
  chosen,
  code,
  costs,
  ENTRIES,
  leaves,
  matches,
  progress,
  QUERIES,
  UPDATED,
  visits,
  walk,
  type Config,
  type Order,
  type QueryId,
  type Scan,
} from './models/pg-btree-lookup'
import { brinRanges, ginRows, levels, mayHold, VARIANTS, writes } from './models/pg-index-views'
import PgBtreeLookup, {
  PgBrinGin,
  PgBtreeHeight,
  PgIndexOrder,
  PgIndexVariants,
  PgIndexWrites,
  PgScanChoice,
} from './pg-btree-lookup'
import { registry } from './registry'

const CONFIGS: Config[] = (Object.keys(QUERIES) as QueryId[]).flatMap((query) =>
  (['customer-first', 'date-first'] as Order[]).flatMap((order) =>
    [false, true].map((covering) => ({ query, order, covering })),
  ),
)
const name = (c: Config) => `${c.query}, ${c.order}${c.covering ? ', covering' : ''}`

describe('pg-btree-lookup model', () => {
  test('leaves are sorted and hold every row once', () => {
    for (const order of ['customer-first', 'date-first'] as const) {
      const pages = leaves(order).flatMap((l) => l.entries.map((e) => e.page))
      expect(pages.toSorted((a, b) => a - b)).toEqual(ENTRIES.map((e) => e.page))
    }
  })

  test.each(CONFIGS.map((c) => [name(c), c] as const))(
    '%s: every scan finds the same rows, and leaves are read in one run',
    (_, c) => {
      const rows = ENTRIES.filter((e) => matches(e, QUERIES[c.query])).map((e) => e.page)
      for (const scan of Object.keys(costs(c)) as Scan[]) {
        const path = visits(c, scan, false)
        const heap = path.filter((v) => v.kind === 'heap').map((v) => v.id)
        const leaf = path.filter((v) => v.kind === 'leaf').map((v) => v.id)
        expect(leaf).toEqual(leaf.map((_x, i) => (leaf[0] ?? 0) + i))
        if (scan === 'Seq Scan') expect(path).toHaveLength(1)
        else if (scan === 'Index Only Scan') expect(heap).toEqual([])
        else expect(heap.toSorted((a, b) => a - b)).toEqual(rows)
        if (scan === 'Bitmap Heap Scan') expect(heap).toEqual(rows)
      }
    },
  )

  test('column order decides how many leaves are read', () => {
    const read = (query: QueryId, order: Order) =>
      visits({ query, order, covering: false }, 'Index Scan', false).filter(
        (v) => v.kind === 'leaf',
      ).length
    expect([read('customer', 'customer-first'), read('customer', 'date-first')]).toEqual([1, 6])
    expect([read('day', 'customer-first'), read('day', 'date-first')]).toEqual([6, 2])
  })

  test('the choice moves with the number of matching rows and the index', () => {
    const pick = (query: QueryId, order: Order = 'customer-first', covering = false) =>
      chosen({ query, order, covering })
    expect([pick('point'), pick('range'), pick('day')]).toEqual([
      'Index Scan',
      'Bitmap Heap Scan',
      'Seq Scan',
    ])
    expect(pick('range', 'customer-first', true)).toBe('Index Only Scan')
  })

  test('an update costs one heap fetch until vacuum sets the bit again', () => {
    const c: Config = { query: 'range', order: 'customer-first', covering: true }
    const heap = (updated: boolean) =>
      visits(c, 'Index Only Scan', updated)
        .filter((v) => v.kind === 'heap')
        .map((v) => v.id)
    expect([heap(false), heap(true)]).toEqual([[], [UPDATED]])
  })

  test('Forward reads every page once and ends', () => {
    for (const c of CONFIGS) {
      const m = walk(c)
      let h = run(m, [])
      for (let i = 0; i < 40; i++)
        h = send(m, h, m.next(stateOf(m, h)) ?? { type: 'predict', value: null })
      const s = stateOf(m, h)
      expect(m.next(s)).toBeNull()
      expect(progress(c, s).read).toHaveLength(visits(c, chosen(c), false).length)
    }
  })

  test('code fits the panel', () => {
    const lines = [
      ...CONFIGS.flatMap(code),
      ...Object.values(VARIANTS).flatMap((v) => [...v.create, ...v.queries.flatMap((q) => q.sql)]),
    ]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (n: string) => screen.getByRole('button', { name: n })
const click = (n: string) => fireEvent.click(button(n))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

test('pg-btree-lookup: the guided run asks, then reads 3 index pages and 2 heap pages', async () => {
  const { container } = render(<PgBtreeLookup />)
  const forward = button('Forward')
  fireEvent.click(forward)
  expect(forward).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('radio', { name: 'Index Scan' }))
  click('Lock in')
  for (let i = 0; i < 8; i++) fireEvent.click(forward)
  expect(screen.getByRole('status')).toHaveTextContent('Result: Bitmap Heap Scan.')
  expect([readout('index pages read'), readout('heap pages read')]).toEqual(['3', '2'])
  expect(await seriousViolations(container)).toEqual([])
  click('Seq Scan')
  fireEvent.click(forward)
  expect([readout('index pages read'), readout('heap pages read')]).toEqual(['0', '24'])
})

describe('small views for the Learn steps', () => {
  test.each([
    ['pg-btree-height', PgBtreeHeight],
    ['pg-scan-choice', PgScanChoice],
    ['pg-index-order', PgIndexOrder],
    ['pg-index-variants', PgIndexVariants],
    ['pg-index-writes', PgIndexWrites],
    ['pg-brin-gin', PgBrinGin],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('height: a hundred times more rows adds one level', () => {
    expect([1_000_000, 100_000_000, 1_000_000_000].map((n) => levels(n).length)).toEqual([3, 4, 4])
    expect(levels(100)).toEqual([1])
  })

  test('scan choice: a table in key order keeps the index scan cheap', () => {
    render(<PgScanChoice />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(screen.getByText('Cheapest: Bitmap Heap Scan')).toBeInTheDocument()
    click('Table stored in key order')
    expect(screen.getByText('Cheapest: Index Scan')).toBeInTheDocument()
  })

  test('order: one day is spread out until the date comes first', () => {
    render(<PgIndexOrder />)
    expect(screen.getByText(/reads 12 of 12 entries to find 3/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: '(created_at, customer_id)' }))
    expect(screen.getByText(/reads 3 of 12 entries to find 3/)).toBeInTheDocument()
  })

  test('order: a part of the index is read, but not only matches', () => {
    render(<PgIndexOrder />)
    fireEvent.click(screen.getByRole('radio', { name: '(created_at, customer_id)' }))
    fireEvent.click(screen.getByRole('radio', { name: 'One customer, from a day' }))
    expect(screen.getByText(/jumps to the first day/)).toBeInTheDocument()
    expect(screen.queryByText(/cannot jump/)).toBeNull()
  })

  test('writes: an index on the changed column ends HOT updates', () => {
    const s = stateOf(
      writes,
      run(writes, [{ type: 'update' }, { type: 'index' }, { type: 'update' }]),
    )
    expect(s.entries).toEqual({ product_id: 1, warehouse_id: 1, qty: 1 })
    render(<PgIndexWrites />)
    click('UPDATE qty')
    expect(screen.getAllByText('untouched')).toHaveLength(2)
  })

  test('BRIN skips ranges only when rows follow the order; GIN intersects its lists', () => {
    const read = (inOrder: boolean) => brinRanges(inOrder).filter((r) => mayHold(r, 4)).length
    expect([read(true), read(false)]).toEqual([1, 6])
    expect([ginRows('red'), ginRows('redM')]).toEqual([['(0,1)', '(0,2)'], ['(0,1)']])
    render(<PgBrinGin />)
    fireEvent.click(screen.getByRole('radio', { name: 'GIN' }))
    expect(
      within(screen.getByRole('region', { name: 'Table products' })).getAllByText('in every list'),
    ).toHaveLength(2)
  })
})
