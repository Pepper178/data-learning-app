import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import {
  code,
  currentLines,
  machine,
  PAGES,
  toReplay,
  visibleQty,
  type WalEvent,
  type WalState,
} from './models/pg-wal-checkpoint'
import { tune } from './models/pg-wal-tuning'
import PgWalCheckpoint, {
  PgWalAsync,
  PgWalBuffers,
  PgWalCommit,
  PgWalRedo,
  PgWalTuning,
} from './pg-wal-checkpoint'
import { registry } from './registry'

const A: WalEvent = { type: 'update', session: 'A' }
const B: WalEvent = { type: 'update', session: 'B' }
const COMMIT_A: WalEvent = { type: 'commit', session: 'A' }
const COMMIT_B: WalEvent = { type: 'commit', session: 'B' }
const CHECKPOINT: WalEvent = { type: 'checkpoint' }
const CRASH: WalEvent = { type: 'crash' }
const ASYNC: WalEvent = { type: 'set-async', on: true }

const after = (...events: WalEvent[]): WalState => stateOf(machine, run(machine, events))
const qty = (s: WalState) => PAGES.map((p) => visibleQty(s, s.buffers[p] ?? s.disk[p]))

/** Follows Forward to the end, skipping the prediction. */
function finish(history: History<WalState, WalEvent>): History<WalState, WalEvent> {
  for (;;) {
    const event = machine.next(stateOf(machine, history)) ?? { type: 'predict', value: null }
    const longer = send(machine, history, event)
    if (longer === history) return history
    history = longer
  }
}
const recovered = (...events: WalEvent[]) =>
  stateOf(machine, finish(run(machine, [...events, CRASH])))

describe('pg-wal-checkpoint model', () => {
  test('an update stays in memory; COMMIT flushes the WAL but no data page', () => {
    const changed = after(A)
    expect(changed.buffers[7]?.dirty).toBe(true)
    expect(changed.flushed).toBe(1)
    const done = after(A, COMMIT_A)
    expect(done.flushed).toBe(3)
    expect(done.disk[7].lsn).toBe(0)
  })

  test('the first change to a page after a redo point logs a full image, the next does not', () => {
    const images = after(A, A, CHECKPOINT, A).wal.flatMap((r) =>
      r.kind === 'update' ? [r.image !== null] : [],
    )
    expect(images).toEqual([true, false, true])
  })

  test('the checkpoint flushes the WAL before a page, even for an open transaction', () => {
    const s = after(B, CHECKPOINT, CHECKPOINT)
    expect(s.disk[9].lsn).toBe(2)
    expect(s.flushed).toBeGreaterThanOrEqual(2)
    expect(visibleQty(s, s.disk[9])).toBe(20)
  })

  test('the redo point moves only when the checkpoint completes', () => {
    expect(after(A, CHECKPOINT, CHECKPOINT).redo).toBe(1)
    expect(after(A, CHECKPOINT, CHECKPOINT, CHECKPOINT).redo).toBe(3)
  })

  test('recovery hides the uncommitted change even when it reached the data file', () => {
    const s = recovered(B, CHECKPOINT, CHECKPOINT, CHECKPOINT)
    expect(s.disk[9].versions.at(-1)?.qty).toBe(19)
    expect(qty(s)).toEqual([10, 20])
  })

  test('an asynchronous commit is lost until its WAL is flushed, by anyone', () => {
    expect(recovered(ASYNC, A, COMMIT_A).crash?.lost).toEqual([801])
    expect(recovered(ASYNC, A, COMMIT_A, { type: 'wal-writer' }).crash?.lost).toEqual([])
    expect(recovered(ASYNC, A, COMMIT_A, B, COMMIT_B).crash?.lost).toEqual([])
  })

  test('a crash during recovery starts again and ends the same', () => {
    const skip: WalEvent = { type: 'predict', value: null }
    const recover: WalEvent = { type: 'recover' }
    const once = run(machine, [A, COMMIT_A, CRASH, skip, recover, recover])
    const twice = finish(send(machine, once, CRASH))
    expect(qty(stateOf(machine, twice))).toEqual([9, 20])
  })

  // What matters most: whatever happened, recovery keeps every flushed commit and nothing
  // else, WAL is never behind a data page, and the answer to the prediction is the outcome.
  test('holds for every sequence of up to five events, crashed at the end', () => {
    const events: WalEvent[] = [A, B, COMMIT_A, COMMIT_B, CHECKPOINT, { type: 'wal-writer' }]
    const failures: string[] = []
    let checked = 0
    const visit = (history: History<WalState, WalEvent>, depth: number) => {
      const s = stateOf(machine, history)
      const end = stateOf(machine, finish(send(machine, history, CRASH)))
      const flushed = new Set(
        s.wal.flatMap((r) => (r.kind === 'commit' && r.lsn <= s.flushed ? [r.xid] : [])),
      )
      const expected = PAGES.map(
        (p) =>
          (s.buffers[p] ?? s.disk[p]).versions.findLast((v) => v.xid === 0 || flushed.has(v.xid))
            ?.qty,
      )
      const answer = `product 7 = ${expected[0]}, product 9 = ${expected[1]}`
      const ok =
        PAGES.every((p) => s.disk[p].lsn <= s.flushed) &&
        String(qty(end)) === String(expected) &&
        end.crash?.answer === answer &&
        end.crash.options.includes(answer)
      if (!ok) failures.push(history.map((h) => JSON.stringify(h.event)).join(' '))
      checked++
      if (depth === 0) return
      for (const e of events) {
        const longer = send(machine, history, e)
        if (longer !== history) visit(longer, depth - 1)
      }
    }
    visit([], 5)
    visit(run(machine, [ASYNC]), 5)
    expect(failures).toEqual([])
    expect(checked).toBeGreaterThan(500)
  })

  test('the code fits the panel and every session event marks a line', () => {
    for (const line of code(true)) expect(line.length).toBeLessThanOrEqual(34)
    for (const e of [A, B, COMMIT_A, COMMIT_B, CHECKPOINT, ASYNC])
      expect(currentLines(e).length).toBeGreaterThan(0)
    expect(toReplay(machine.initial)).toBe(0)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('pg-wal-checkpoint visual', () => {
  test('the guided run crashes, asks, and brings back every flushed commit', async () => {
    const { container } = render(<PgWalCheckpoint />)
    // Role queries over the whole scene are slow, so find the button once.
    const forward = button('Forward')
    const step = (times: number) => {
      for (let i = 0; i < times; i++) fireEvent.click(forward)
    }
    step(1)
    expect(place('Shared buffers').getByText('dirty')).toBeInTheDocument()
    expect(place('WAL buffers').getByText(/T801 page 7: qty 9 \+ full page/)).toBeInTheDocument()
    step(9)
    expect(place('Shared buffers').getByText('nothing left')).toBeInTheDocument()
    expect(forward).toHaveAttribute('aria-disabled', 'true')
    expect(await seriousViolations(container)).toEqual([])

    fireEvent.click(screen.getByRole('radio', { name: 'product 7 = 8, product 9 = 20' }))
    fireEvent.click(button('Lock in'))
    step(4)
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
    expect(readout('committed changes lost')).toBe('0')
  })

  test('with synchronous_commit off, a crash right after COMMIT loses it', async () => {
    const user = userEvent.setup()
    render(<PgWalCheckpoint />)
    await user.click(button('synchronous_commit = off'))
    await user.click(button('UPDATE product 7'))
    await user.click(button('COMMIT A'))
    await user.click(button('Crash the server'))
    expect(readout('committed changes lost')).toBe('1')
  })
})

describe('small views for the Learn steps', () => {
  const click = (name: string) => fireEvent.click(button(name))

  test.each([
    ['pg-wal-buffers', PgWalBuffers],
    ['pg-wal-commit', PgWalCommit],
    ['pg-wal-redo', PgWalRedo],
    ['pg-wal-tuning', PgWalTuning],
    ['pg-wal-async', PgWalAsync],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('buffers: the data file changes only when dirty pages are written', () => {
    render(<PgWalBuffers />)
    click('UPDATE product 7')
    click('COMMIT')
    expect(place('Shared buffers').getByText('dirty')).toBeInTheDocument()
    expect(place('Data files').getAllByText(/qty 10/)).toHaveLength(1)
    click('Write dirty pages')
    expect(place('Shared buffers').queryByText('dirty')).toBeNull()
    expect(place('Data files').getAllByText(/qty 9/)).toHaveLength(1)
  })

  test('commit: three updates in one transaction wait for one flush', () => {
    render(<PgWalCommit />)
    for (let i = 0; i < 3; i++) click('UPDATE product 7')
    click('COMMIT')
    expect(readout('updates')).toBe('3')
    expect(readout('WAL flushes waited for')).toBe('1')
    expect(place('WAL buffers').getByText('empty')).toBeInTheDocument()
  })

  test('redo: pg_control moves only at the last phase', () => {
    render(<PgWalRedo />)
    click('Start checkpoint')
    for (let i = 0; i < 2; i++) click('Continue checkpoint')
    expect(readout('redo point in pg_control')).toBe('LSN 1')
    click('Continue checkpoint')
    expect(readout('redo point in pg_control')).toBe('LSN 5')
    expect(readout('WAL records a crash would replay')).toBe('0')
  })

  test('tuning: volume starts checkpoints until max_wal_size leaves room for the timer', () => {
    expect(tune(1)).toMatchObject({ interval: 13, timed: 0, warns: true })
    expect(tune(32)).toMatchObject({ interval: 300, timed: 12, requested: 0, warns: false })
    render(<PgWalTuning />)
    expect(screen.getByText(/13 seconds apart/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } })
    expect(readout('num_requested in an hour')).toBe('0')
  })

  test('async: the commit is lost before the flush and safe after it', () => {
    render(<PgWalAsync />)
    click('COMMIT')
    click('Crash the server')
    expect(readout('of them lost')).toBe('1')
    click('Back')
    click('WAL writer flushes')
    click('Crash the server')
    expect(readout('of them lost')).toBe('0')
  })
})
