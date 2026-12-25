import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsReplicationLag, {
  DsCommitLevels,
  DsGitSyncLag,
  DsMonotonicReads,
  DsOneOrThree,
  DsWalOrder,
} from './ds-replication-lag'
import { run, stateOf } from './kit/sim'
import { MONOTONIC, REPLAY, replicaView, WAL } from './models/ds-consistency-views'
import {
  code,
  machine,
  seenOnPrimary,
  type Mode,
  type ReplicationEvent,
} from './models/ds-replication-lag'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = ReplicationEvent | PredictEvent
const MODES: Mode[] = ['async', 'sync-on', 'remote-apply']
const WRITE: Event = { type: 'write' }
const SEND: Event = { type: 'send' }
const FLUSH: Event = { type: 'flush' }
const REPLAY_IT: Event = { type: 'replay' }
const REPLICA: Event = { type: 'replica' }
const CRASH: Event = { type: 'crash' }
const PROMOTE: Event = { type: 'promote' }
const PRIMARY_READ: Event = { type: 'read', from: 'primary' }
const REPLICA_READ: Event = { type: 'read', from: 'replica' }
const SKIP: Event = { type: 'predict', value: null }
const EVENTS = [WRITE, SEND, FLUSH, REPLAY_IT, REPLICA, CRASH, PROMOTE, PRIMARY_READ, REPLICA_READ]

const after = (mode: Mode, ...events: Event[]) => {
  const m = machine(mode)
  return stateOf(m, run(m, events)).s
}

describe('ds-replication-lag model', () => {
  test('async: the app may read an old value, and a failover may lose a saved update', () => {
    expect(after('async', WRITE, REPLICA_READ).read).toEqual({
      from: 'replica',
      value: 0,
      stale: true,
    })
    expect(after('async', WRITE, CRASH, PROMOTE).lost).toBe(1)
    expect(after('async', WRITE, SEND, CRASH, PROMOTE).lost).toBe(0)
  })

  test('on returns at the flush, remote_apply at the replay', () => {
    expect(after('sync-on', WRITE, SEND).waiting).toBe(1)
    const on = after('sync-on', WRITE, SEND, FLUSH)
    expect([on.waiting, on.acked, on.replayed]).toEqual([null, 1, 0])
    expect(after('remote-apply', WRITE, SEND, FLUSH).waiting).toBe(1)
    expect(after('remote-apply', WRITE, SEND, FLUSH, REPLAY_IT, REPLICA_READ).read?.stale).toBe(
      false,
    )
  })

  test('a replica that is down returns an error, not an old value', () => {
    for (const mode of MODES)
      expect(after(mode, REPLICA, REPLICA_READ).read).toEqual({
        from: 'replica',
        value: 'error',
        stale: false,
      })
  })

  test('a replica that is down stops synchronous commits only', () => {
    expect(after('async', REPLICA, WRITE).acked).toBe(1)
    const s = after('sync-on', REPLICA, WRITE)
    expect(s.waiting).toBe(1)
    expect(seenOnPrimary(s)).toBe(0)
    expect(after('sync-on', REPLICA, WRITE, REPLICA, SEND, FLUSH).acked).toBe(1)
  })

  test.each(MODES)('holds in every reachable state: %s', (mode) => {
    const m = machine(mode)
    const states = reachable(m, EVENTS, 60_000)
    for (const state of states) {
      const { s, question } = state
      expect(s.replayed).toBeLessThanOrEqual(s.flushed)
      expect(s.flushed).toBeLessThanOrEqual(s.received)
      expect(s.received).toBeLessThanOrEqual(s.written)
      if (mode !== 'async') {
        expect(s.lost).toBe(0)
        expect(s.acked).toBeLessThanOrEqual(s.flushed)
      }
      if (mode === 'remote-apply') expect(s.read?.stale ?? false).toBe(false)
      if (question) expect(question.options).toContain(question.answer)
    }
    for (const state of states.filter((_, i) => i % 7 === 0))
      expect(toEnd(m, state, SKIP).s.readAfter).toBe(true)
    for (const line of code(mode)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

test('ds-replication-lag: async loses the second update, remote_apply keeps it', () => {
  render(<DsReplicationLag />)
  click('Forward')
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  pick('pending')
  click('Lock in')
  click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('You predicted it.')
  expect(region('App').getByText('too old')).toBeInTheDocument()
  for (let i = 0; i < 12; i++) click('Forward')
  expect(readout('saved updates lost')).toBe('1')

  pick('Sync (remote_apply)')
  expect(readout('saved updates lost')).toBe('0')
  for (let i = 0; i < 4; i++) click('Forward')
  click('Skip')
  for (let i = 0; i < 12; i++) click('Forward')
  expect(region('Replica').getByText('packed')).toBeInTheDocument()
  expect(readout('saved updates lost')).toBe('0')
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-one-or-three', DsOneOrThree],
    ['ds-wal-order', DsWalOrder],
    ['ds-commit-levels', DsCommitLevels],
    ['ds-monotonic-reads', DsMonotonicReads],
    ['ds-git-sync-lag', DsGitSyncLag],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('one instance waits for its node; three fail over', () => {
    render(<DsOneOrThree />)
    click('Lose node 1')
    expect(button('Fail over')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('stopped')).toBeInTheDocument()
    pick('instances: 3')
    click('Lose node 1')
    click('Fail over')
    expect(screen.getByText('working')).toBeInTheDocument()
    click('Node 1 returns')
    expect(region('Node 1').getByText('replica')).toBeInTheDocument()
  })

  test('a lagging replica never shows half a sale', () => {
    for (let i = 0; i <= WAL.length; i++) {
      const v = replicaView(i)
      expect(v.orders + v.stock).toBe(11)
    }
    expect(toEnd(REPLAY, REPLAY.initial).replayed).toBe(WAL.length)
  })

  test('alternating replicas go back in time; staying on one does not', () => {
    const values = (...events: ('read' | 'stick' | 'catch-up')[]) =>
      stateOf(
        MONOTONIC,
        run(
          MONOTONIC,
          events.map((type) => ({ type })),
        ),
      ).seen.map((x) => x.value)
    expect(values('read', 'read', 'read')).toEqual([5, 12, 5])
    expect(values('stick', 'read', 'read', 'read')).toEqual([5, 5, 5])
  })

  test('the copy is at most one period behind, and survives without Git', () => {
    render(<DsGitSyncLag />)
    click('Merge a change')
    expect(region('Copy that Airflow reads').getByText('behind')).toBeInTheDocument()
    for (let i = 0; i < 3; i++) click('Wait 10 s')
    expect(region('Copy that Airflow reads').getByText('up to date')).toBeInTheDocument()
    click('Git goes down')
    for (let i = 0; i < 3; i++) click('Wait 10 s')
    expect(screen.getByText(/The pull fails/)).toBeInTheDocument()
  })
})

describe('ds-replication-lag: with a dead primary', () => {
  const noteOf = (mode: Mode, ...events: Event[]) => run(machine(mode), events).at(-1)?.note

  test('stopping the replica does not promise more commits', () => {
    for (const mode of MODES)
      for (const events of [
        [CRASH, REPLICA],
        [WRITE, CRASH, REPLICA],
      ])
        expect(noteOf(mode, ...events)).toMatch(/No server is left/)
  })

  test('pg_stat_replication gives no answer', () => {
    render(<DsReplicationLag />)
    click('Primary dies')
    expect(screen.queryByText('no replica connected')).toBeNull()
    expect(screen.getAllByText('no answer').length).toBeGreaterThanOrEqual(4)
  })
})
