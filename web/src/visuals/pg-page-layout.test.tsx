import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import {
  code,
  freeBytes,
  heap,
  indexFindsAll,
  lookup,
  rowsPerPage,
  WHERE,
  type Fillfactor,
  type HeapEvent,
  type HeapState,
} from './models/pg-page-layout'
import { rounds, rowOf, toast } from './models/pg-page-views'
import PgPageLayout, {
  PgFillfactor,
  PgHeapRead,
  PgToast,
  PgTupleWidth,
  PgUpdateHot,
} from './pg-page-layout'
import { registry } from './registry'

const U7: HeapEvent = { type: 'update', product: 7 }
const U8: HeapEvent = { type: 'update', product: 8 }
const DEL: HeapEvent = { type: 'delete', product: 9 }
const READ: HeapEvent = { type: 'select', product: 7 }
const VACUUM: HeapEvent = { type: 'vacuum' }
const INSERT: HeapEvent = { type: 'insert' }
const QTY: HeapEvent = { type: 'qty-index' }
const after = (f: Fillfactor, ...events: HeapEvent[]) => {
  const m = heap(f)
  return stateOf(m, run(m, events))
}

describe('pg-page-layout model', () => {
  test('INSERT fills a page only up to its fillfactor', () => {
    expect([rowsPerPage(100), rowsPerPage(70), rowsPerPage(50)]).toEqual([6, 4, 3])
    const s = after(70, INSERT)
    expect(s.pages).toHaveLength(2)
  })

  test('with room and no index on qty the update is HOT; otherwise every index grows', () => {
    const hot = after(70, U7)
    expect([hot.hot, hot.byProduct.length, hot.pages.length]).toEqual([1, 4, 1])
    const full = after(100, U7)
    expect([full.hot, full.byProduct.length, full.pages.length]).toEqual([0, 7, 2])
    const indexed = after(70, QTY, U7)
    expect([indexed.hot, indexed.byProduct.length, indexed.byQty?.length]).toEqual([0, 5, 5])
    expect(indexed.pages).toHaveLength(1)
  })

  test('pruning turns the first line pointer into a redirect, without VACUUM', () => {
    const s = after(70, U7, U7, U7)
    expect(s.done.vacuumed).toBe(false)
    expect(s.pages[0]?.items[0]?.kind).toBe('redirect')
    expect(lookup(s, 7).path[0]).toEqual({ page: 0, lp: 1 })
  })

  test('a deleted row keeps its pointer until VACUUM has cleaned the index', () => {
    const s = after(70, DEL)
    expect(s.byProduct).toHaveLength(4)
    const clean = after(70, DEL, VACUUM)
    expect(clean.byProduct).toHaveLength(3)
    expect(clean.pages[0]?.items[2]?.kind).toBe('unused')
    // Three rows and an unused pointer: the next row takes that pointer.
    expect(after(70, DEL, VACUUM, INSERT).pages[0]?.items[2]?.kind).toBe('normal')
  })

  // Whatever happens, the index finds the newest version of every row, and no page overflows.
  test.each([70, 100] as const)('holds for every sequence of up to five events at %i', (f) => {
    const m = heap(f)
    const events = [U7, U8, DEL, READ, VACUUM, INSERT, QTY]
    const failures: string[] = []
    let checked = 0
    const visit = (h: History<HeapState, HeapEvent>, depth: number) => {
      const s = stateOf(m, h)
      const entries = [...s.byProduct, ...(s.byQty ?? [])]
      const ok =
        indexFindsAll(s) &&
        s.pages.every((p) => freeBytes(p) >= 0) &&
        entries.every((e) => {
          const kind = s.pages[e.at.page]?.items[e.at.lp - 1]?.kind
          return kind !== undefined && kind !== 'unused'
        })
      if (!ok) failures.push(h.map((x) => x.event.type).join(' '))
      checked++
      if (depth === 0) return
      for (const e of events) {
        const longer = send(m, h, e)
        if (longer !== h) visit(longer, depth - 1)
      }
    }
    visit([], 5)
    expect(failures).toEqual([])
    expect(checked).toBeGreaterThan(5_000)
  })

  test('the prediction matches the update, and Forward ends', () => {
    for (const f of [100, 70] as const) {
      const m = heap(f)
      for (const first of [[], [QTY], [DEL], [U7, U7]]) {
        let h = run(m, first)
        for (let i = 0; i < 30; i++)
          h = send(m, h, m.next(stateOf(m, h)) ?? { type: 'predict', value: null })
        expect(m.next(stateOf(m, h))).toBeNull()
        const asked = h.find((x) => x.state.question?.revealed)?.state
        if (!asked) continue
        const { found } = lookup(asked, 7)
        expect(WHERE.indexOf(asked.question?.answer as (typeof WHERE)[number])).toBe(
          found?.page === 1 ? 2 : asked.hot > 0 ? 0 : 1,
        )
      }
    }
  })

  test('code fits the panel', () => {
    for (const line of code(heap(100).initial)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

test('pg-page-layout: the guided run asks, stays on the page, and reuses a pointer', async () => {
  const { container } = render(<PgPageLayout />)
  const forward = button('Forward')
  fireEvent.click(forward)
  expect(forward).toHaveAttribute('aria-disabled', 'true')
  expect(await seriousViolations(container)).toEqual([])
  fireEvent.click(screen.getByRole('radio', { name: WHERE[0] }))
  click('Lock in')
  fireEvent.click(forward)
  expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
  expect(place('Index on product_id').getAllByText(/product 7/)).toHaveLength(1)
  for (let i = 0; i < 10; i++) fireEvent.click(forward)
  expect(readout('of them HOT (n_tup_hot_upd)')).toBe(readout('updates (n_tup_upd)'))
  fireEvent.click(screen.getByRole('radio', { name: '100 (default)' }))
  click('UPDATE product 7')
  expect(place('Page 1').getByText(/product 7, qty 9/)).toBeInTheDocument()
  expect(place('Index on product_id').getAllByText(/product 7/)).toHaveLength(2)
})

describe('small views for the Learn steps', () => {
  test.each([
    ['pg-heap-read', PgHeapRead],
    ['pg-tuple-width', PgTupleWidth],
    ['pg-update-hot', PgUpdateHot],
    ['pg-toast', PgToast],
    ['pg-fillfactor', PgFillfactor],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('read: one row loads one page, a count loads all four', () => {
    render(<PgHeapRead />)
    click('SELECT one customer')
    expect(place('Shared buffers (memory)').getAllByText(/all 8 kB/)).toHaveLength(1)
    click('SELECT count(*)')
    expect(place('Shared buffers (memory)').getAllByText(/all 8 kB/)).toHaveLength(4)
  })

  test('width: four ints take 40 bytes and a pointer, as the lesson says', () => {
    expect(rowOf(4)).toEqual({ data: 16, overhead: 28, perPage: 185 })
    expect(rowOf(2).perPage).toBe(226)
  })

  test('update: the lookup goes through line pointer 1 to the newest version', () => {
    render(<PgUpdateHot />)
    click('UPDATE product 7')
    click('SELECT product 7')
    expect(place('Page 0').getAllByText(/followed/)).toHaveLength(2)
  })

  test('toast: a value moves out only when the row stays over 2 kB', () => {
    expect(toast(500, 3)).toEqual({ inline: 500, chunks: 0, compressed: false })
    expect(toast(3_000, 3)).toEqual({ inline: 1_000, chunks: 0, compressed: true })
    expect(toast(3_000, 1)).toEqual({ inline: 18, chunks: 2, compressed: false })
    expect(toast(30_000, 3).chunks).toBe(6)
  })

  test('fillfactor: free space makes every update HOT, a full page does not', () => {
    const share = (f: Fillfactor) => {
      const m = rounds(f)
      const s = stateOf(m, run(m, [{ type: 'round' }, { type: 'round' }]))
      return s.hot / s.updates
    }
    expect(share(70)).toBe(1)
    expect(share(50)).toBe(1)
    expect(share(100)).toBeLessThan(0.8)
  })
})
