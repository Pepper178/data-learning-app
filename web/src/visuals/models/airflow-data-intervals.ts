// The runs of a daily DAG on a time axis: which slice of orders each run covers, when it really
// starts, and what catchup, a pause and a backfill do to days that were missed.
//
// Checked 2026-12-25 by running the timetable classes of Airflow 3.4.1 with a fixed clock, and in
// - cron strings, catchup, start_date:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html
// - trigger and data-interval timetables compared:
//   https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/timetable.html
// - backfill dates and the default behaviour "none":
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/backfill.html
// Example values: the dates and the number of orders. Simplified: queued runs finish together.
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export type Timetable = 'cron' | 'cron-interval' | 'data-interval'

export interface ScheduleConfig {
  timetable: Timetable
  catchup: boolean
}

/** Day d is 02:00 on d December; day 0 is 30 November. The clock always shows 09:00. */
export interface Run {
  kind: 'scheduled' | 'backfill'
  start: number
  end: number
  /** The moment the timetable planned, and the moment it was really created. */
  planned: number
  created: number
  done: boolean
}

export interface ScheduleState {
  day: number
  paused: boolean
  /** Days passed since the DAG was paused by the learner. */
  pausedDays: number
  runs: readonly Run[]
}

export type ScheduleEvent = { type: 'unpause' | 'pause' | 'day' | 'work' | 'backfill' }

export const START_DAY = 1
export const FIRST_NOW = 4
export const LAST_DAY = 7
/** The clock shows 09:00, seven hours after the cron time. */
export const CLOCK = 7 / 24
/** Orders created from 02:00 on day i until 02:00 on day i + 1. */
export const ORDERS = [96, 118, 104, 131, 99, 87, 142] as const
/** --from-date 2026-12-01 --to-date 2026-12-04, both at 00:00. */
const BACKFILL_TICKS = [1, 2, 3]

export const dayName = (d: number) => (d === 0 ? '30 Nov' : `${d} Dec`)
export const at2 = (d: number) => `${dayName(d)} 02:00`

/** A cron tick as a run: where the interval of each timetable lies. */
function window(timetable: Timetable, tick: number): Pick<Run, 'start' | 'end' | 'planned'> {
  if (timetable === 'data-interval') return { start: tick, end: tick + 1, planned: tick + 1 }
  const length = timetable === 'cron' ? 0 : 1
  return { start: tick - length, end: tick, planned: tick }
}

/** The next run the scheduler plans, as in next_dagrun_info. */
export function nextRun(c: ScheduleConfig, s: Pick<ScheduleState, 'day' | 'runs'>) {
  const last = Math.max(
    -1,
    ...s.runs.map((r) => (c.timetable === 'data-interval' ? r.start : r.planned)),
  )
  const latest = c.timetable === 'data-interval' ? s.day - 1 : s.day
  const tick = Math.max(START_DAY, last + 1, c.catchup ? 0 : latest)
  return window(c.timetable, tick)
}

/** Creates every run that is due now. */
function schedule(c: ScheduleConfig, s: ScheduleState): ScheduleState {
  const runs = [...s.runs]
  for (;;) {
    const next = nextRun(c, { day: s.day, runs })
    if (next.planned > s.day) return { ...s, runs }
    // On an ordinary night the run is created on time, long before the clock shows 09:00.
    const onTime = next.planned === s.day && !s.paused && s.pausedDays === 0 && runs.length > 0
    runs.push({
      ...next,
      kind: 'scheduled',
      created: onTime ? next.planned : s.day + CLOCK,
      done: false,
    })
  }
}

export const rowsOf = (r: Run) => (r.end > r.start ? (ORDERS[r.start] ?? 0) : 0)

/** The slices of orders that are in orders_daily, by start day. */
export function loaded(s: ScheduleState): number[] {
  const starts = s.runs.filter((r) => r.done && rowsOf(r) > 0).map((r) => r.start)
  return [...new Set(starts)].sort((a, b) => a - b)
}

const queued = (s: ScheduleState) => s.runs.filter((r) => !r.done)

/** Runs a backfill would create: dates in the range that have no run yet. */
function backfillRuns(c: ScheduleConfig, s: ScheduleState): Run[] {
  return BACKFILL_TICKS.map((tick) => window(c.timetable, tick))
    .filter((w) => w.end < s.day + CLOCK && !s.runs.some((r) => r.start === w.start))
    .map((w) => ({ ...w, kind: 'backfill', created: s.day + CLOCK, done: false }))
}

const count = (n: number) => (n === 1 ? '1 run' : `${n} runs`)

function step(
  c: ScheduleConfig,
  s: ScheduleState,
  e: ScheduleEvent,
): Outcome<ScheduleState> | null {
  const waiting = queued(s).length
  switch (e.type) {
    case 'unpause': {
      if (!s.paused) return null
      const state = { ...schedule(c, s), paused: false, pausedDays: 0 }
      const n = state.runs.length - s.runs.length
      const why = c.catchup
        ? 'catchup=True: every planned run that was missed is created now.'
        : 'catchup=False: only the latest planned run is created. Older ones are left out for good.'
      return {
        state,
        note: `The DAG is switched on at 09:00 on ${dayName(s.day)}. The scheduler creates ${count(n)}. ${n === 0 ? 'Nothing was missed.' : why}`,
      }
    }
    case 'pause':
      if (s.paused || waiting) return null
      return {
        state: { ...s, paused: true, pausedDays: 0 },
        note: 'The DAG is paused, for example while the source is repaired. Time goes on, but the scheduler creates no runs.',
      }
    case 'day': {
      if (waiting || s.day >= LAST_DAY) return null
      const later = { ...s, day: s.day + 1 }
      if (s.paused)
        return {
          state: { ...later, pausedDays: s.pausedDays + 1 },
          note: `It is 09:00 on ${dayName(later.day)}. 02:00 went by without a run, because the DAG is paused.`,
        }
      const state = schedule(c, later)
      const run = state.runs.at(-1)
      if (!run) return null
      return {
        state,
        note:
          run.end === run.start
            ? `At ${at2(run.planned)} a run was created. Its interval starts and ends at that same moment.`
            : `At ${at2(run.planned)}, the moment its interval ended, a run was created for ${at2(run.start)} to ${at2(run.end)}.`,
      }
    }
    case 'work': {
      if (!waiting || s.paused) return null
      const rows = queued(s).reduce((sum, r) => sum + rowsOf(r), 0)
      return {
        state: { ...s, runs: s.runs.map((r) => ({ ...r, done: true })) },
        note:
          rows === 0
            ? `${count(waiting)} succeeded and loaded nothing: no order is created at or after 02:00 and also before 02:00. No task fails, so no alert is sent.`
            : waiting === 1
              ? `1 run succeeded. It loaded only the ${rows} orders of its own interval, no matter when it ran.`
              : `${count(waiting)} succeeded. Each one loaded only the orders of its own interval, ${rows} in total, no matter when it ran.`,
      }
    }
    case 'backfill': {
      if (s.paused || waiting) return null
      const made = backfillRuns(c, s)
      if (made.length === 0) return null
      return {
        state: { ...s, runs: [...s.runs, ...made] },
        note: `The backfill creates ${count(made.length)} for dates in its range that have no run. They start now, but keep the old intervals.`,
      }
    }
  }
}

export function scheduleMachine(c: ScheduleConfig) {
  const base: Machine<ScheduleState, ScheduleEvent> = {
    initial: { day: FIRST_NOW, paused: true, pausedDays: 0, runs: [] },
    intro:
      'orders_daily has start_date 1 December 02:00, but it was switched off until now: 09:00 on 4 December. Switch it on and see which runs appear.',
    step: (s, e) => step(c, s, e),
    next: (s) => {
      const can = (type: ScheduleEvent['type']) => step(c, s, { type }) !== null
      if (s.paused)
        return { type: s.runs.length > 0 && s.pausedDays < 2 && can('day') ? 'day' : 'unpause' }
      if (can('work')) return { type: 'work' }
      if (s.day === FIRST_NOW) return { type: 'day' }
      if (can('backfill')) return { type: 'backfill' }
      return s.day < FIRST_NOW + 2 ? { type: 'day' } : null
    },
  }
  return predictOnce(base, {
    ask: (s, after) => {
      const next = s.runs.length === 0 ? after({ type: 'unpause' }) : null
      return (
        next && {
          text: 'how many runs does the scheduler create when you unpause the DAG?',
          options: ['1 run', '3 runs', '4 runs'],
          answer: count(next.runs.length),
          why: c.catchup
            ? 'With catchup, every planned run since start_date counts.'
            : 'Without catchup, only the latest planned run counts, however old start_date is.',
        }
      )
    },
    decides: (e) => e.type === 'unpause',
    place: 'list of runs',
  })
}

const SCHEDULE: Record<Timetable, readonly string[]> = {
  cron: ['schedule="0 2 * * *",'],
  'cron-interval': [
    'schedule=CronTriggerTimetable(',
    '  "0 2 * * *", timezone="UTC",',
    '  interval=timedelta(days=1)),',
  ],
  'data-interval': [
    'schedule=',
    '  CronDataIntervalTimetable(',
    '    "0 2 * * *", timezone="UTC"),',
  ],
}

/** Arguments of the DAG. */
export const code = (c: ScheduleConfig): string[] => [
  ...SCHEDULE[c.timetable],
  'start_date=datetime(2026,12,1,2),',
  `catchup=${c.catchup ? 'True' : 'False'},`,
]

export const BACKFILL = [
  'airflow backfill create \\',
  '  --dag-id orders_daily \\',
  '  --from-date 2026-12-01 \\',
  '  --to-date 2026-12-04',
] as const

/** The lines the last event is about. */
export function codeLines(c: ScheduleConfig, e: { type: string } | null): number[] {
  const lines = code(c)
  if (e?.type === 'unpause') return [lines.length - 2, lines.length - 1]
  if (e?.type === 'day' || e?.type === 'work') return SCHEDULE[c.timetable].map((_, i) => i)
  return []
}
