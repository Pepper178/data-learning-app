// Small models for the Learn steps on MVCC; the versions and snapshots come from
// pg-mvcc-snapshots.ts. Checked against https://www.postgresql.org/docs/17/monitoring-stats.html
// (pg_stat_activity.backend_xmin), .../runtime-config-client.html (the timeouts) and
// .../explicit-locking.html (FOR UPDATE).
import type { Machine } from '../kit/sim'

import {
  judge,
  type MvccEvent,
  type MvccState,
  type Name,
  type Snapshot,
} from './pg-mvcc-snapshots'

// ---------- One version against one snapshot ----------

export const SNAPSHOT: Snapshot = { xmin: 801, xmax: 805, running: [801, 803] }

/** All of these have committed by now. That does not matter: the snapshot is older. */
const XACTS = { 790: 'committed', 801: 'committed', 804: 'committed', 806: 'committed' } as const

export const XMINS = ['790', '801', '804', '806'] as const
export const XMAXES = ['none', '801', '804', '806'] as const

export function verdict(xmin: string, xmax: string) {
  const version = {
    id: 1,
    product: 7,
    qty: 10,
    xmin: Number(xmin),
    xmax: xmax === 'none' ? null : Number(xmax),
  }
  return judge(version, SNAPSHOT, XACTS, null)
}

// ---------- Lost update: three ways to write the same sale ----------

export type Fix = 'app' | 'atomic' | 'lock'

export const FIXES: Record<Fix, { label: string; lines: readonly string[] }> = {
  app: {
    label: 'Number from the app',
    lines: [
      'SELECT qty FROM inventory …;',
      'UPDATE inventory',
      '  SET qty = :read - 1 …;',
      'COMMIT;',
    ],
  },
  atomic: {
    label: 'SET qty = qty - 1',
    lines: ['UPDATE inventory', '  SET qty = qty - 1 …;', 'COMMIT;'],
  },
  lock: {
    label: 'SELECT … FOR UPDATE',
    lines: [
      'SELECT qty FROM inventory …',
      '  FOR UPDATE;',
      'UPDATE inventory',
      '  SET qty = :read - 1 …;',
      'COMMIT;',
    ],
  },
}

/** The next statement of a session that sells one unit in this way. */
export function nextStatement(
  s: MvccState,
  by: Name,
  fix: Fix,
): { label: string; event: MvccEvent } {
  const me = s.sessions[by]
  if (me.wrote || me.done) return { label: `${by}: COMMIT`, event: { type: 'commit', by } }
  const mustRead = fix !== 'atomic' && me.read === null
  if (!mustRead) return { label: `${by}: UPDATE`, event: { type: 'write', by } }
  return fix === 'lock'
    ? { label: `${by}: SELECT FOR UPDATE`, event: { type: 'lock', by } }
    : { label: `${by}: SELECT`, event: { type: 'select', by } }
}

// ---------- Long transactions ----------

export interface Backend {
  pid: number
  state: 'idle in transaction' | 'active'
  start: string
  xmin: number
}

export interface ActivityState {
  hour: number
  nextXid: number
  backends: readonly Backend[]
}
export type ActivityEvent = { type: 'end' } | { type: 'hour' }

const PER_HOUR = 400_000

export const oldest = (s: ActivityState): Backend | undefined =>
  s.backends.toSorted((a, b) => a.xmin - b.xmin)[0]
export const horizonOf = (s: ActivityState) => oldest(s)?.xmin ?? s.nextXid

export const activity: Machine<ActivityState, ActivityEvent> = {
  initial: {
    hour: 9,
    nextXid: 4_000_000,
    backends: [
      { pid: 4312, state: 'active', start: '03:00', xmin: 1_600_000 },
      { pid: 5120, state: 'idle in transaction', start: '08:00', xmin: 3_600_000 },
    ],
  },
  intro:
    'It is 09:00. Session 4312 has been running one long export since 03:00. Session 5120 opened a Repeatable Read transaction at 08:00 and is idle. Let time pass, or end the oldest transaction.',
  step(s, e) {
    if (e.type === 'hour') {
      if (s.hour >= 14) return null
      return {
        state: { ...s, hour: s.hour + 1, nextXid: s.nextXid + PER_HOUR },
        note: `One hour and 400,000 transactions later. ${oldest(s) ? `The horizon has not moved: session ${oldest(s)?.pid} still holds it.` : 'No old snapshot is open, so the horizon moves along.'}`,
      }
    }
    const first = oldest(s)
    if (!first) return null
    const state = { ...s, backends: s.backends.filter((b) => b !== first) }
    const next = oldest(state)
    return {
      state,
      note:
        `Session ${first.pid} is ended. ` +
        (next
          ? `The horizon moves up to the next oldest snapshot, held by ${next.pid}.`
          : 'No old snapshot is left, so vacuum may remove every dead version.'),
    }
  },
  next: () => null,
}
