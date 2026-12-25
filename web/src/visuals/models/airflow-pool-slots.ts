// Four DAG runs compete for slots, ten minutes at a time. The scheduler goes through the waiting
// tasks by priority and queues a task only if parallelism, its pool, max_active_tasks and
// max_active_runs all have room.
//
// Checked 2026-12-25 in the scheduler of Airflow 3.4 and the docs:
// - the order (priority_weight, then logical_date) and the checks:
//   https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/jobs/scheduler_job_runner.py
// - at max_active_runs the next scheduled run is not created until an active one ends
//   (_create_dag_runs, exceeds_max_non_backfill), same file
// - pools: https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/pools.html
// - the settings: https://airflow.apache.org/docs/apache-airflow/stable/configurations-ref.html
// Example values: all limits are smaller than the defaults (32, 16, 16, 128), so they fit on a
// screen; every task takes ten minutes. Simplified: the tasks of a run do not depend on each other.
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export interface Limits {
  parallelism: number
  pool: number
  maxActiveTasks: number
  maxActiveRuns: number
  /** priority_weight of the tasks of finance_close; all others have 1. */
  weight: number
}

export const DEFAULTS: Limits = {
  parallelism: 8,
  pool: 3,
  maxActiveTasks: 4,
  maxActiveRuns: 1,
  weight: 1,
}

/** The runs in the order of their logical_date. */
export const RUNS = [
  {
    id: 'orders1',
    dag: 'orders_load',
    name: 'orders_load, 1 Dec',
    short: 'orders 1',
    tasks: 5,
    pool: true,
  },
  {
    id: 'clicks',
    dag: 'clicks_load',
    name: 'clicks_load, 2 Dec',
    short: 'clicks',
    tasks: 5,
    pool: false,
  },
  {
    id: 'orders2',
    dag: 'orders_load',
    name: 'orders_load, 2 Dec',
    short: 'orders 2',
    tasks: 5,
    pool: true,
  },
  {
    id: 'finance',
    dag: 'finance_close',
    name: 'finance_close, 2 Dec',
    short: 'finance',
    tasks: 2,
    pool: true,
  },
] as const
export type RunId = (typeof RUNS)[number]['id']
type Counts = Readonly<Record<RunId, number>>

export interface SlotState {
  running: Counts
  done: Counts
  /** A run whose task hangs: it keeps its slot until its timeout. */
  hung: RunId | null
  /** One hang a night: the table has room for the delay of one. */
  hadHang: boolean
  /** Running tasks in each period so far. */
  history: readonly Counts[]
}
export type SlotEvent = { type: 'tick' | 'hang' | 'timeout' }

export type LimitName =
  'parallelism' | 'pool postgres_orders' | 'max_active_tasks' | 'max_active_runs'

export const PERIODS = 9
const NONE: Counts = { orders1: 0, clicks: 0, orders2: 0, finance: 0 }
const sum = (c: Counts) => RUNS.reduce((n, r) => n + c[r.id], 0)

export const waitingOf = (s: SlotState, id: RunId) =>
  (RUNS.find((r) => r.id === id)?.tasks ?? 0) - s.done[id] - s.running[id]
export const total = (s: SlotState) => sum(s.running)
export const inPool = (s: SlotState) => RUNS.reduce((n, r) => n + (r.pool ? s.running[r.id] : 0), 0)

const runDone = (s: SlotState, id: RunId) => waitingOf(s, id) + s.running[id] === 0
/** The second run of orders_load is active only if max_active_runs has room for it. */
export const active = (l: Limits, s: SlotState, id: RunId) =>
  id !== 'orders2' || l.maxActiveRuns > 1 || runDone(s, 'orders1')

/** Every limit that keeps the next task of this run waiting now. */
export function heldBy(l: Limits, s: SlotState, id: RunId): LimitName[] {
  if (waitingOf(s, id) === 0) return []
  if (!active(l, s, id)) return ['max_active_runs']
  const run = RUNS.find((r) => r.id === id)
  const held: LimitName[] = []
  if (run?.pool && inPool(s) >= l.pool) held.push('pool postgres_orders')
  if (s.running[id] >= l.maxActiveTasks) held.push('max_active_tasks')
  if (total(s) >= l.parallelism) held.push('parallelism')
  return held
}

/** One pass of the scheduler: queue tasks by priority while every limit has room. */
function fill(l: Limits, s: SlotState): SlotState {
  let state = s
  const byPriority = [...RUNS].sort(
    (a, b) =>
      Number(b.id === 'finance') * (l.weight - 1) - Number(a.id === 'finance') * (l.weight - 1),
  )
  for (const { id } of byPriority)
    while (waitingOf(state, id) > 0 && heldBy(l, state, id).length === 0)
      state = { ...state, running: { ...state.running, [id]: state.running[id] + 1 } }
  return state
}

export const finished = (s: SlotState) => RUNS.every((r) => runDone(s, r.id))
/** Minutes until the last task of finance_close was done, or null. */
export function financeDone(s: SlotState): number | null {
  return s.done.finance < 2 ? null : (s.history.findLastIndex((h) => h.finance > 0) + 1) * 10
}

function describe(l: Limits, s: SlotState): string {
  const free = l.parallelism - total(s)
  const reasons = new Map<string, number>()
  for (const r of RUNS) {
    const held = heldBy(l, s, r.id)
    if (held.length > 0) {
      const key = held.join(' and ')
      reasons.set(key, (reasons.get(key) ?? 0) + waitingOf(s, r.id))
    }
  }
  if (reasons.size === 0) return `${total(s)} tasks run, and no limit holds a task back.`
  const text = [...reasons].map(([why, n]) => `${n} by ${why}`).join(', ')
  return `${total(s)} tasks run. Held back: ${text}.${free > 0 ? ` ${free} ${free === 1 ? 'slot stays' : 'slots stay'} empty, because another limit is full first.` : ''}`
}

function step(l: Limits, s: SlotState, e: SlotEvent): Outcome<SlotState> | null {
  switch (e.type) {
    case 'tick': {
      if (finished(s)) return null
      const running = { ...NONE, ...(s.hung && { [s.hung]: 1 }) }
      const done = { ...s.done }
      for (const r of RUNS) done[r.id] += s.running[r.id] - running[r.id]
      const next = fill(l, { ...s, running, done })
      if (total(next) === 0)
        return {
          state: next,
          note: `All ${sum(next.done)} tasks are done. finance_close was ready after ${financeDone(next)} minutes.`,
        }
      if (s.history.length >= PERIODS || (s.hung && total(s) === 1 && total(next) === 1))
        return null
      return {
        state: { ...next, history: [...next.history, next.running] },
        note: `Minute ${s.history.length * 10}. ${describe(l, next)}`,
      }
    }
    case 'hang':
      if (s.hadHang || s.running.orders1 === 0) return null
      return {
        state: { ...s, hung: 'orders1', hadHang: true },
        note: 'One task of orders_load waits for a database lock and does nothing. It still counts as running, so it keeps its worker slot and its pool slot.',
      }
    case 'timeout':
      if (!s.hung) return null
      return {
        state: { ...s, hung: null },
        note: 'execution_timeout stops the hanging query and its retry works. When these ten minutes are over, the task is done and both slots are free.',
      }
  }
}

export function slotMachine(l: Limits) {
  const base: Machine<SlotState, SlotEvent> = {
    initial: { running: NONE, done: NONE, hung: null, hadHang: false, history: [] },
    intro:
      'Four runs have 17 tasks to do. Three of them read the same Postgres database through a pool. Start the scheduler and see which limit is full first.',
    step: (s, e) => step(l, s, e),
    next: (s) => {
      if (step(l, s, { type: 'tick' })) return { type: 'tick' }
      return s.hung ? { type: 'timeout' } : null
    },
  }
  const OPTIONS = ['None of them', 'One', 'Both'] as const
  return predictOnce(base, {
    ask: (s, after) => {
      const next = s.history.length === 0 ? after({ type: 'tick' }) : null
      if (!next) return null
      const held = heldBy(l, next, 'finance')
      return {
        text: 'finance_close has 2 tasks ready. How many of them start in the first ten minutes?',
        options: OPTIONS,
        answer: OPTIONS[next.running.finance] ?? OPTIONS[0],
        why:
          held.length > 0
            ? `What is full: ${held.join(' and ')}.${l.weight === 1 ? ' With equal priority, the run with the oldest logical date goes first.' : ''}`
            : l.weight > 1
              ? 'Its priority_weight is the highest, so it takes slots before all others.'
              : 'Every limit still had room when its turn came.',
      }
    },
    decides: (e) => e.type === 'tick',
    place: 'slots',
  })
}

export const code = (l: Limits) => [
  '# airflow.cfg, [core]',
  `parallelism = ${l.parallelism}`,
  '',
  '# every DAG',
  `@dag(max_active_tasks=${l.maxActiveTasks},`,
  `     max_active_runs=${l.maxActiveRuns})`,
  '',
  '# tasks that read Postgres',
  '@task(pool="postgres_orders")',
  '',
  '# tasks of finance_close',
  `@task(priority_weight=${l.weight},`,
  '      pool="postgres_orders")',
]

const LINE: Record<LimitName, number> = {
  parallelism: 1,
  max_active_tasks: 4,
  max_active_runs: 5,
  'pool postgres_orders': 8,
}
/** The settings that hold tasks back now. */
export function codeLines(l: Limits, s: SlotState): number[] {
  if (s.history.length === 0) return []
  return [...new Set(RUNS.flatMap((r) => heldBy(l, s, r.id)))].map((name) => LINE[name])
}
