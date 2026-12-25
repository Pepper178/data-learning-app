import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import { run, send, stateOf } from './kit/sim'
import LiquidClustering, { ReclusterKeys } from './liquid-clustering'
import {
  CLUSTER,
  code,
  filesRead,
  MACHINE,
  type ClusterEvent,
  type ClusterState,
} from './models/liquid-clustering'
import { effective, skipping } from './models/liquid-views'
import { PredictiveUpkeep, SkippingMinMax } from './liquid-views'

const after = (...events: ClusterEvent[]) => stateOf(CLUSTER, run(CLUSTER, events))
const alter = (keys: 'customer_id' | 'order_date' | 'both' | null): ClusterEvent => ({
  type: 'alter',
  keys,
})
const optimize: ClusterEvent = { type: 'optimize', full: false }
const full: ClusterEvent = { type: 'optimize', full: true }
const insert: ClusterEvent = { type: 'insert' }
const EVENTS: ClusterEvent[] = [
  alter('customer_id'),
  alter('order_date'),
  alter('both'),
  alter(null),
  optimize,
  full,
  insert,
]
const rows = (s: ClusterState) =>
  s.files
    .flatMap((f) => f.rows.map((r) => `${r.d}:${r.c}`))
    .sort()
    .join()

describe('liquid-clustering model', () => {
  test('ALTER rewrites nothing; OPTIMIZE regroups; plain OPTIMIZE keeps old keys', () => {
    const start = after()
    expect(after(alter('order_date')).files).toBe(start.files)
    const clustered = after(optimize)
    expect(filesRead(start.files, 'customer_id')).toBe(4)
    expect(filesRead(clustered.files, 'customer_id')).toBe(1)
    expect(filesRead(clustered.files, 'order_date')).toBe(4)
    const changed = after(optimize, alter('order_date'), optimize)
    expect(changed.files.map((f) => f.id)).toEqual(clustered.files.map((f) => f.id))
    const redone = after(optimize, alter('order_date'), full)
    expect(filesRead(redone.files, 'order_date')).toBe(1)
  })

  test('rows written while the table had no keys wait for OPTIMIZE FULL', () => {
    const on = after(optimize, alter(null), insert, alter('customer_id'))
    const plain = CLUSTER.step(on, optimize)
    expect(plain?.state.files).toBe(on.files)
    expect(plain?.note).toMatch(/f9, f10 were written while the table had no keys/)
    const all = CLUSTER.step(on, full)?.state
    expect(all?.files.every((f) => f.by === 'customer_id')).toBe(true)
    // The four files already clustered by the current key are not rewritten.
    expect(all?.removed).toBe(6)
  })

  test('a query that reads every file does not claim that others are skipped', () => {
    const note = (s: ClusterState) => CLUSTER.step(s, { type: 'query', column: 'order_date' })?.note
    expect(note(after())).toMatch(/1 of 4 files\. The others are skipped/)
    expect(note(after(optimize))).toMatch(/4 of 4 files\. No range rules a file out/)
  })

  test('two keys help both queries, neither as much as one key', () => {
    const s = after(alter('both'), optimize)
    expect(filesRead(s.files, 'order_date')).toBe(2)
    expect(filesRead(s.files, 'customer_id')).toBe(2)
  })

  test('no path loses or copies a row, and only OPTIMIZE changes files', () => {
    // Every path of six events; ids grow for ever, so a full search would not end.
    let level = [CLUSTER.initial]
    for (let i = 0; i < 6; i++)
      level = level.flatMap((s) => EVENTS.flatMap((e) => CLUSTER.step(s, e)?.state ?? []))
    for (const s of level) {
      const expected = s.inserted ? 24 : 16
      expect(s.files.flatMap((f) => f.rows)).toHaveLength(expected)
      expect(new Set(rows(s).split(',')).size).toBe(expected)
      expect(new Set(s.files.map((f) => f.id)).size).toBe(s.files.length)
    }
  })

  test('code fits a phone', () => {
    for (const e of EVENTS)
      for (const line of code(after(), e)) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('Forward asks once and ends from any point', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.inserted).toBe(true)
    expect(filesRead(s.files, 'customer_id')).toBeGreaterThan(0)
    for (const e of EVENTS) {
      const history = send(MACHINE, run(MACHINE, [optimize]), e)
      expect(() => playThrough(MACHINE, history)).not.toThrow()
    }
  })

  test('small views compute', () => {
    expect(skipping('arrived', 8).filter((f) => f.read)).toHaveLength(3)
    expect(skipping('grouped', 8).filter((f) => f.read)).toHaveLength(1)
    expect(effective('DISABLE', 'INHERIT')).toEqual({ on: false, from: 'the schema' })
    expect(effective('DISABLE', 'ENABLE').on).toBe(true)
  })
})

describe('liquid-clustering visuals', () => {
  test('set keys, optimize, change keys', async () => {
    const user = userEvent.setup()
    const { container } = render(<LiquidClustering />)
    expect(readout('files read')).toBe('4 of 4')
    await user.click(button('OPTIMIZE'))
    expect(readout('files read')).toBe('1 of 4')
    await user.click(button('order_date'))
    await user.click(radio('They are regrouped'))
    await user.click(button('Lock in'))
    await user.click(button('OPTIMIZE'))
    expect(screen.getByText(/rewrites nothing/, { selector: '.stepper__caption' })).toBeVisible()
    await user.click(button('OPTIMIZE FULL'))
    await user.click(radio("order_date = '2026-03-02'"))
    expect(readout('files read')).toBe('1 of 4')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const user = userEvent.setup()
    const view = render(<ReclusterKeys />)
    await user.click(button('ALTER to order_date'))
    await user.click(button('OPTIMIZE FULL'))
    expect(screen.getAllByText('read')).toHaveLength(1)
    expect(await seriousViolations(view.container)).toEqual([])
    view.unmount()
    const skip = render(<SkippingMinMax />)
    expect(screen.getByText(/3 of 3 files read/)).toBeInTheDocument()
    await user.click(radio('grouped by date'))
    expect(screen.getByText(/1 of 3 files read/)).toBeInTheDocument()
    expect(await seriousViolations(skip.container)).toEqual([])
    skip.unmount()
    const upkeep = render(<PredictiveUpkeep />)
    fireEvent.click(screen.getAllByRole('radio', { name: 'DISABLE' }).at(-1) as HTMLElement)
    expect(screen.getByText(/Off for this table: decided by the table/)).toBeInTheDocument()
    expect(await seriousViolations(upkeep.container)).toEqual([])
  })
})
