// Small models for the Learn steps on vacuum. Checked against, for PostgreSQL 17 and 18,
// https://www.postgresql.org/docs/18/routine-vacuuming.html,
// https://www.postgresql.org/docs/18/runtime-config-vacuum.html (cost settings and defaults),
// .../view-pg-replication-slots.html, .../view-pg-prepared-xacts.html, and autovacuum.c.
import type { Machine } from '../kit/sim'

// ---------- Who holds the horizon ----------

export type Blocker = 'session' | 'slot' | 'standby' | 'prepared'

/** Example output of the query that finds each blocker, and what releases it. */
export const BLOCKERS: Record<
  Blocker,
  { label: string; sql: readonly string[]; row: readonly [string, string][]; fix: string }
> = {
  session: {
    label: 'Idle session',
    sql: [
      'SELECT pid, state, backend_xmin',
      'FROM pg_stat_activity',
      'WHERE backend_xmin IS NOT NULL;',
    ],
    row: [
      ['pid', '4312'],
      ['state', 'idle in transaction'],
      ['backend_xmin', '1200'],
    ],
    fix: 'End it with SELECT pg_terminate_backend(4312). Its snapshot goes with it.',
  },
  slot: {
    label: 'Replication slot',
    sql: ['SELECT slot_name, active,', '  xmin, catalog_xmin', 'FROM pg_replication_slots;'],
    row: [
      ['slot_name', 'standby_2'],
      ['active', 'f'],
      ['xmin', '1200'],
      ['catalog_xmin', '(empty)'],
    ],
    fix: "Bring the consumer back, or drop the slot with SELECT pg_drop_replication_slot('standby_2').",
  },
  standby: {
    label: 'Standby feedback',
    sql: ['SELECT application_name,', '  state, backend_xmin', 'FROM pg_stat_replication;'],
    row: [
      ['application_name', 'standby_1'],
      ['state', 'streaming'],
      ['backend_xmin', '1200'],
    ],
    fix: 'End the long query on the standby. With hot_standby_feedback on, the standby reports its oldest xid here.',
  },
  prepared: {
    label: 'Prepared transaction',
    sql: ['SELECT gid, prepared,', '  transaction', 'FROM pg_prepared_xacts;'],
    row: [
      ['gid', 'order-sync-88'],
      ['prepared', '2026-12-03 02:10'],
      ['transaction', '1200'],
    ],
    fix: 'Finish it with COMMIT PREPARED or ROLLBACK PREPARED. It has no session to end, and it survives a restart.',
  },
}

// ---------- When autovacuum starts ----------

export const TABLE_ROWS = [10_000, 1_000_000, 50_000_000, 200_000_000, 1_000_000_000] as const
export const SCALE_FACTORS = ['0.2', '0.05', '0.01'] as const
export type ScaleFactor = (typeof SCALE_FACTORS)[number]

/** Dead tuples needed before autovacuum starts. The cap exists since PostgreSQL 18. */
export function trigger(rows: number, factor: ScaleFactor, cap: boolean): number {
  const threshold = 50 + Number(factor) * rows
  return cap ? Math.min(threshold, 100_000_000) : threshold
}

// ---------- The cost budget ----------

const MISS = 2
const DIRTY = 20
export const POINTS_PER_PAGE = MISS + DIRTY
export const SLEEP_MS = 2
const BATCH = 5

export interface CostState {
  limit: 200 | 1000
  balance: number
  pages: number
  sleeps: number
}
export type CostEvent = { type: 'work' } | { type: 'sleep' } | { type: 'limit' }

export const cost: Machine<CostState, CostEvent> = {
  initial: { limit: 200, balance: 0, pages: 0, sleeps: 0 },
  intro:
    'One autovacuum worker starts with 0 points. Let it clean pages until its budget is used up.',
  step(s, e) {
    if (e.type === 'limit') {
      const limit = s.limit === 200 ? 1000 : 200
      return { state: { ...s, limit }, note: `The cost limit is now ${limit} points per round.` }
    }
    if (e.type === 'sleep') {
      if (s.balance < s.limit) return null
      return {
        state: { ...s, balance: 0, sleeps: s.sleeps + 1 },
        note: `The worker sleeps for about ${SLEEP_MS} ms, and the counter starts again from 0.`,
      }
    }
    if (s.balance >= s.limit) return null
    // The counter is checked after each page, so it can end a little over the limit.
    const n = Math.min(BATCH, Math.ceil((s.limit - s.balance) / POINTS_PER_PAGE))
    const balance = s.balance + n * POINTS_PER_PAGE
    return {
      state: { ...s, balance, pages: s.pages + n },
      note:
        `${n} pages read from disk and changed: ${n} × (${MISS} + ${DIRTY}) points. ` +
        (balance >= s.limit
          ? 'The limit is reached, so the worker must sleep now.'
          : 'It may go on.'),
    }
  },
  next: () => null,
}

/** The most a round allows, if the work itself took no time. */
export function maxMbPerS(limit: number): number {
  const pages = Math.ceil(limit / POINTS_PER_PAGE)
  return Math.round((pages * 8 * 1000) / SLEEP_MS / 1024)
}

// ---------- Comparing 32-bit xids ----------

/** Transactions since the row was inserted, in billions. */
export const XID_AGES = [0.1, 0.5, 1, 1.5, 2, 2.2, 3] as const
const HALF = 2 ** 31

/** An xid within 2^31 behind the current one is past, the rest is future. Frozen is always past. */
export function looksPast(billions: number, frozen: boolean): boolean {
  return frozen || billions * 1e9 < HALF
}
