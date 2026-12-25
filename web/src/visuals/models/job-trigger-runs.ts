// One hour of a job: what starts its runs, and what happens to a start while a run is active.
// Schedules use Quartz cron: https://docs.databricks.com/aws/en/jobs/scheduled
// File arrival and table update, with wait after last change:
// https://docs.databricks.com/aws/en/jobs/file-arrival-triggers
// https://docs.databricks.com/aws/en/jobs/trigger-table-update
// Max concurrent runs (1 by default), queueing and skipped runs:
// https://docs.databricks.com/aws/en/jobs/advanced
// A continuous job keeps one run active: https://docs.databricks.com/aws/en/jobs/continuous
// A paused trigger starts no runs; active runs finish (the lesson's source, same pages).
// Arrival times and run lengths are example values, and checks are drawn as instant.
import { predictOnce } from './predict-once'

export type Trigger = 'schedule' | 'file' | 'table' | 'continuous'
export type Source = 'files' | 'commits'

export const HOUR = 60
export const EVERY = 15
/** Minutes at which data lands: three close together, then one later. */
const ARRIVALS = [2, 4, 6, 33]

export interface Settings {
  trigger: Trigger
  source: Source
  length: 10 | 25
  queue: boolean
  /** Wait after last change, minutes; used by the data triggers. */
  quiet: 0 | 5
}

export interface Run {
  /** When the trigger fired. */
  fired: number
  /** Null while it is queued. */
  start: number | null
  /** How many arrivals it took. */
  took: number
}

export interface TriggerState extends Settings {
  t: number
  paused: boolean
  arrivals: readonly number[]
  /** Arrivals a run has taken, counted from the first. */
  taken: number
  /** Arrivals a data trigger has already fired for. */
  seen: number
  runs: readonly Run[]
  skipped: readonly number[]
}

export type TriggerEvent =
  { type: 'advance' } | { type: 'land' } | { type: 'pause' } | ({ type: 'set' } & Settings)

export const endOf = (s: Settings, r: Run) => (r.start === null ? null : r.start + s.length)
export const activeRun = (s: TriggerState) =>
  s.runs.find((r) => r.start !== null && r.start + s.length > s.t)
export const landed = (s: TriggerState) => s.arrivals.filter((a) => a <= s.t).length
const watches = (s: Settings) =>
  (s.trigger === 'file' && s.source === 'files') ||
  (s.trigger === 'table' && s.source === 'commits')

const unit = (s: Settings, n: number) => {
  const one = s.source === 'files' ? 'file' : 'commit'
  return n === 0 ? `no new ${one}s` : n === 1 ? `1 ${one}` : `${n} ${one}s`
}

/** When the data trigger fires next, if nothing else lands. */
function dataFire(s: TriggerState): number | null {
  if (!watches(s) || s.paused) return null
  const n = landed(s)
  if (n <= s.seen) return null
  return Math.max(s.t + 1, (s.arrivals[n - 1] ?? 0) + s.quiet)
}

/** The next minute at which something happens, or null at the end of the hour. */
export function nextMinute(s: TriggerState): number | null {
  if (s.t >= HOUR) return null
  const run = activeRun(s)
  const times = [
    ...s.arrivals.filter((a) => a > s.t),
    ...(s.trigger === 'schedule' ? [EVERY, 2 * EVERY, 3 * EVERY] : []).filter((m) => m > s.t),
    ...(run?.start != null ? [run.start + s.length] : []),
    ...(s.trigger === 'continuous' && !run && !s.paused ? [s.t + 1] : []),
    dataFire(s) ?? HOUR,
  ]
  return Math.min(HOUR, ...times.filter((m) => m > s.t))
}

/** Applies everything that happens at minute `t`. */
function at(before: TriggerState, t: number): { state: TriggerState; said: string[] } {
  let s: TriggerState = { ...before, t }
  const said: string[] = []
  const arrived = s.arrivals.filter((a) => a === t && a > before.t).length
  if (arrived > 0) said.push(`A ${s.source === 'files' ? 'file' : 'commit'} lands.`)
  for (const r of s.runs)
    if (r.start !== null && r.start + s.length === t) said.push('The active run ends.')

  const start = (fired: number) => {
    const took = landed(s) - s.taken
    s = { ...s, runs: [...s.runs, { fired, start: t, took }], taken: s.taken + took }
    said.push(`A run starts and finds ${unit(s, took)}.`)
  }
  // A queued run goes first.
  const waiting = s.runs.findIndex((r) => r.start === null)
  if (waiting >= 0 && !activeRun(s)) {
    const took = landed(s) - s.taken
    s = {
      ...s,
      runs: s.runs.map((r, i) => (i === waiting ? { ...r, start: t, took } : r)),
      taken: s.taken + took,
    }
    said.push(`The queued run starts and finds ${unit(s, took)}.`)
  }

  const fire = () => {
    if (!activeRun(s)) return start(t)
    if (s.queue) {
      s = { ...s, runs: [...s.runs, { fired: t, start: null, took: 0 }] }
      said.push('The trigger fires while a run is active: the new run is queued.')
    } else {
      s = { ...s, skipped: [...s.skipped, t] }
      said.push('The trigger fires while a run is active: the new run is skipped.')
    }
  }
  if (!s.paused && t < HOUR) {
    if (s.trigger === 'schedule' && t % EVERY === 0) fire()
    if (watches(s) && landed(s) > s.seen) {
      const last = s.arrivals[landed(s) - 1] ?? 0
      if (t >= last + s.quiet) {
        s = { ...s, seen: landed(s) }
        fire()
      } else if (arrived > 0) said.push(`The trigger waits ${s.quiet} quiet minutes.`)
    }
    if (s.trigger === 'continuous') {
      // The next run comes within a minute of the last; drawn as one minute.
      const last = s.runs.at(-1)
      if (!last) start(t)
      else if (last.start !== null && t > last.start + s.length) start(t)
    }
  }
  if (arrived > 0 && !watches(s) && (s.trigger === 'file' || s.trigger === 'table'))
    said.push('The trigger does not watch this, so nothing happens.')
  return { state: s, said }
}

const fresh = (s: Settings): TriggerState => {
  const empty: TriggerState = {
    trigger: s.trigger,
    source: s.source,
    length: s.length,
    queue: s.queue,
    quiet: s.quiet,
    t: 0,
    paused: false,
    arrivals: ARRIVALS,
    taken: 0,
    seen: 0,
    runs: [],
    skipped: [],
  }
  // The schedule and the continuous job have a run at minute 0.
  return at({ ...empty, t: -1 }, 0).state
}

export const started = (s: TriggerState) => s.runs.filter((r) => r.start !== null)
export const emptyRuns = (s: TriggerState) => started(s).filter((r) => r.took === 0).length

function step(s: TriggerState, event: TriggerEvent) {
  switch (event.type) {
    case 'set': {
      const { trigger, source, length, queue, quiet } = event
      if (
        trigger === s.trigger &&
        source === s.source &&
        length === s.length &&
        queue === s.queue &&
        quiet === s.quiet
      )
        return null
      return {
        state: fresh({ trigger, source, length, queue, quiet }),
        note: 'A new hour with these settings. Step forward.',
      }
    }
    case 'advance': {
      const m = nextMinute(s)
      if (m === null) return null
      const { state, said } = at(s, m)
      if (m === HOUR) said.push('The hour is over.')
      return { state, note: `Minute ${m}. ${said.join(' ') || 'Nothing new.'}` }
    }
    case 'land': {
      const m = s.t + 1
      if (m >= HOUR || s.arrivals.includes(m)) return null
      return {
        state: { ...s, arrivals: [...s.arrivals, m].sort((a, b) => a - b) },
        note: `One more ${s.source === 'files' ? 'file' : 'commit'} is on its way: it lands at minute ${m}.`,
      }
    }
    case 'pause':
      if (s.t >= HOUR) return null
      return {
        state: { ...s, paused: !s.paused },
        note: s.paused
          ? 'The trigger is on again.'
          : 'The trigger is paused: no new runs. A run that is active goes on to its end.',
      }
  }
}

const BUCKETS = ['none', '1', '2 or 3', '4 or more']

/** How many runs will have started by the end of the hour, if the learner changes nothing. */
function runsByTheEnd(s: TriggerState): string {
  let now = s
  for (let m = nextMinute(now); m !== null; m = nextMinute(now)) now = at(now, m).state
  const n = started(now).length
  return BUCKETS[n === 0 ? 0 : n === 1 ? 1 : n < 4 ? 2 : 3] ?? ''
}

export const MACHINE = predictOnce<TriggerState, TriggerEvent>(
  {
    initial: fresh({ trigger: 'file', source: 'files', length: 10, queue: true, quiet: 0 }),
    intro: 'One hour of a job with max concurrent runs 1. Step forward.',
    step,
    next: (s) => (nextMinute(s) === null ? null : { type: 'advance' }),
  },
  {
    place: 'job',
    ask: (s) =>
      s.t < HOUR
        ? {
            text: 'How many runs start in this hour?',
            options: BUCKETS,
            answer: runsByTheEnd(s),
            why: 'Count the times the trigger fired, and what an active run did to each of them.',
          }
        : null,
    decides: (event, s) => event.type === 'advance' && nextMinute(s) === HOUR,
  },
)

export function code(s: Settings & { paused: boolean }): string[] {
  const status = `  pause_status: ${s.paused ? 'PAUSED' : 'UNPAUSED'}`
  const concurrency = ['max_concurrent_runs: 1', 'queue:', `  enabled: ${s.queue}`]
  if (s.trigger === 'schedule')
    return [
      'schedule:',
      '  quartz_cron_expression:',
      '    "0 0/15 * * * ?"',
      '  timezone_id: UTC',
      status,
      ...concurrency,
    ]
  if (s.trigger === 'continuous') return ['continuous:', status]
  const quiet = s.quiet
    ? ['    # plus wait after last change:', `    # ${s.quiet * 60} seconds`]
    : []
  return s.trigger === 'file'
    ? [
        'trigger:',
        status,
        '  file_arrival:',
        '    url: >-',
        '      /Volumes/raw/sales/orders/',
        ...quiet,
        ...concurrency,
      ]
    : [
        'trigger:',
        status,
        '  table_update:',
        '    table_names:',
        '    - main.bronze.orders',
        ...quiet,
        ...concurrency,
      ]
}
