// An hourly CronJob on a time axis: what its controller does at each schedule, and whenever a
// Job of it ends. Follows syncCronJob in the source, pkg/controller/cronjob/cronjob_controllerv2.go
// and utils.go (mostRecentScheduleTime), read on the main branch in December 2026. See also
// https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/.
// - Of all missed schedules only the most recent one can still start, and only within
//   startingDeadlineSeconds if that is set.
// - Forbid starts nothing while a Job is active. When that Job ends, the controller looks again,
//   so the latest missed run can start late.
//
// Simplified: a run is one pod that starts at once and always succeeds, and a replaced run
// stops at once. The slow run and all times are example values, in minutes after midnight.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type Policy = 'Allow' | 'Forbid' | 'Replace'
export const NORMAL_MIN = 20
export const DEADLINE_MIN = 10
export const FROM = 60
export const TO = 360
export const SCHEDULES = [60, 120, 180, 240, 300] as const
/** How long the controller takes to come back after the learner starts it. */
const BACK_MIN = 15

export interface Setup {
  policy: Policy
  /** Length of the 01:00 run. */
  slow: number
  /** startingDeadlineSeconds: 600 is set. */
  deadline: boolean
}

export interface Run {
  schedule: number
  start: number
  /** When it will be done, if nobody stops it. */
  done: number
  /** When it was stopped by Replace. */
  stopped: number | null
}

export interface State {
  setup: Setup
  now: number
  runs: readonly Run[]
  /** status.lastScheduleTime */
  last: number
  down: boolean
}

export type Event = { type: 'tick' } | { type: 'controller'; on: boolean }

export const clock = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export const endOf = (r: Run) => r.stopped ?? r.done
export const active = (s: State) => s.runs.filter((r) => r.stopped === null && r.done > s.now)
const latest = (now: number) => SCHEDULES.findLast((t) => t <= now)
const tooLate = (s: State, schedule: number) => s.setup.deadline && schedule + DEADLINE_MIN < s.now

export type Slot = 'ahead' | 'started' | 'may start late' | 'never started'
/** What became of a schedule by now. */
export function slot(s: State, schedule: number): Slot {
  if (s.runs.some((r) => r.schedule === schedule)) return 'started'
  if (schedule > s.now) return 'ahead'
  const open = schedule === latest(s.now) && schedule > s.last && !tooLate(s, schedule)
  return open ? 'may start late' : 'never started'
}

/** The controller compares the schedule with the Jobs it knows, and starts at most one. */
function sync(s: State): Outcome<State> {
  const due = latest(s.now)
  if (due === undefined || due <= s.last) return { state: s, note: 'Nothing is due.' }
  const running = active(s)
  if (tooLate(s, due))
    return {
      state: s,
      note: `The ${clock(due)} run is ${s.now - due} minutes late, and startingDeadlineSeconds allows ${DEADLINE_MIN}. It is never started.`,
    }
  if (s.setup.policy === 'Forbid' && running.length > 0)
    return {
      state: s,
      note: `${clock(due)} is due, but the ${clock(running[0]?.schedule ?? 0)} run is still active. Forbid: the controller starts nothing now.`,
    }
  const replaced = s.setup.policy === 'Replace' ? running : []
  const missed = SCHEDULES.filter((t) => t > s.last && t < due).map(clock)
  const run: Run = {
    schedule: due,
    start: s.now,
    done: s.now + (due === SCHEDULES[0] ? s.setup.slow : NORMAL_MIN),
    stopped: null,
  }
  return {
    state: {
      ...s,
      last: due,
      runs: [...s.runs.map((r) => (replaced.includes(r) ? { ...r, stopped: s.now } : r)), run],
    },
    note:
      (replaced.length > 0
        ? `Replace: the controller deletes the ${replaced.map((r) => clock(r.schedule)).join(', ')} run, unfinished, and starts the ${clock(due)} run.`
        : running.length > 0
          ? `Allow: the ${clock(due)} run starts although the ${running.map((r) => clock(r.schedule)).join(', ')} run is still active. ${running.length + 1} runs now work on the same data.`
          : s.now > due
            ? `The controller finds the ${clock(due)} run still missing and starts it ${s.now - due} minutes late.`
            : `It is ${clock(due)}: the controller creates a Job.`) +
      (missed.length > 0
        ? ` Of the missed runs only the latest can start: ${missed.join(' and ')} never will.`
        : ''),
  }
}

/** The next time something happens by itself. */
function nextMoment(s: State): number | null {
  const times = [...SCHEDULES.filter((t) => t > s.now), ...active(s).map((r) => r.done)]
  return times.length > 0 ? Math.min(...times) : null
}

function tick(s: State): Outcome<State> | null {
  const now = nextMoment(s)
  if (now === null) return null
  const ended = active(s).filter((r) => r.done === now)
  const after = { ...s, now }
  const end =
    ended.length > 0
      ? `${clock(now)}: the ${ended.map((r) => clock(r.schedule)).join(', ')} run is done. `
      : ''
  if (s.down)
    return {
      state: after,
      note: `${end}${(SCHEDULES as readonly number[]).includes(now) ? `${clock(now)} is due, but the CronJob controller is down. Nobody creates a Job.` : 'The controller is still down.'}`,
    }
  const due = latest(now)
  const { state, note } = sync(after)
  return {
    state,
    note: due !== undefined && due > s.last ? end + note : `${end}Nothing else is due.`,
  }
}

function step(s: State, e: Event): Outcome<State> | null {
  if (e.type === 'tick') return tick(s)
  if (e.on === !s.down) return null
  // At the end of the axis nothing is left that an outage could change.
  if (!e.on && nextMoment(s) === null) return null
  if (!e.on)
    return {
      state: { ...s, down: true },
      note: 'The control plane is being updated: the CronJob controller is down. Pods that run go on running.',
    }
  const until = s.now + BACK_MIN
  let waiting = s
  for (let t = nextMoment(waiting); t !== null && t <= until; t = nextMoment(waiting))
    waiting = { ...waiting, now: t }
  const { state, note } = sync({ ...waiting, now: until, down: false })
  return {
    state,
    note: `${clock(until)}: the controller is back and compares the schedule with the Jobs. ${note}`,
  }
}

const OPTION: Record<Policy, string> = {
  Allow: 'It starts a second run beside it',
  Forbid: 'It does not start the 02:00 run now',
  Replace: 'It stops the old run and starts a new one',
}

export const cronjob = (setup: Setup): Machine<Asked<State>, Event | PredictEvent> =>
  predictOnce<State, Event>(
    {
      initial: { setup, now: 50, runs: [], last: 0, down: false },
      intro: `It is 00:50. The CronJob runs every hour and usually takes ${NORMAL_MIN} minutes. Tonight the 01:00 run needs ${setup.slow}. Press Forward to go to the next moment when something happens.`,
      step,
      next: (s) => (nextMoment(s) === null ? null : { type: 'tick' }),
    },
    {
      place: 'cluster',
      ask: (s) =>
        s.now === SCHEDULES[0] && setup.slow > 60 && !s.down
          ? {
              text: 'at 02:00 the 01:00 run is still active. What does the controller do?',
              options: Object.values(OPTION),
              answer: OPTION[setup.policy],
              why: `That is concurrencyPolicy ${setup.policy}. The default is Allow, so without this field runs can overlap.`,
            }
          : null,
      decides: (e) => e.type === 'tick',
    },
  )

/** The most runs that were active at the same moment so far. */
export const mostAtOnce = (s: State) =>
  Math.max(
    0,
    ...s.runs.map((r) => s.runs.filter((o) => o.start <= r.start && endOf(o) > r.start).length),
  )

export const manifest = ({ policy, deadline }: Setup): string[] => [
  'kind: CronJob',
  'spec:',
  '  schedule: "0 * * * *"',
  `  concurrencyPolicy: ${policy}`,
  ...(deadline ? [`  startingDeadlineSeconds: ${DEADLINE_MIN * 60}`] : []),
  '  jobTemplate: ...',
]
