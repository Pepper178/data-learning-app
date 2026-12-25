// One night, hour by hour: three sensors wait for partner files and share 4 worker slots with 12
// jobs. Who holds a slot while a sensor waits, in poke, reschedule and deferrable mode.
//
// Checked 2026-12-25:
// - poke holds the slot, reschedule frees it between checks, timeout counts from the first try:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/sensors.html
// - deferral, the triggerer, and a task resuming on a worker:
//   https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/deferring.html
// - the wait loop: https://github.com/apache/airflow/blob/main/task-sdk/src/airflow/sdk/bases/sensor.py
// Example values: the times, 4 slots, 12 jobs of one hour each, one check an hour. Simplified: a
// check, and the moment a task needs to defer or resume, takes seconds and is not drawn as an hour.
import { predictOnce } from './predict-once'
import type { Machine, Outcome } from '../kit/sim'

export type Mode = 'poke' | 'reschedule' | 'deferrable'
export type SensorName = 'A' | 'B' | 'C'
export type SensorState =
  'scheduled' | 'running' | 'up_for_reschedule' | 'deferred' | 'success' | 'failed'

export const SENSORS: readonly SensorName[] = ['A', 'B', 'C']
export const LANDS: Record<SensorName, number> = { A: 2, B: 4, C: 6 }
export const SLOTS = 4
export const JOBS = 12
export const HOURS = 8
export const TIMEOUT = 7

export interface Hour {
  /** What held each worker slot: a sensor, a job, or nothing. */
  slots: readonly (SensorName | 'job' | null)[]
  /** Waits the triggerer watched. */
  watched: number
}

export interface NightState {
  /** Hours that have passed. */
  hours: readonly Hour[]
  sensors: Readonly<Record<SensorName, SensorState>>
  triggerer: boolean
  lost: boolean
  jobsDone: number
  /** Times a sensor task was started on a worker. */
  starts: number
}

export type NightEvent = { type: 'hour' | 'stopTriggerer' | 'startTriggerer' | 'lose' }

export const clock = (h: number) => `${String(h).padStart(2, '0')}:00`
export const waiting = (s: NightState) =>
  SENSORS.filter((n) => s.sensors[n] !== 'success' && s.sensors[n] !== 'failed')
export const landed = (s: NightState, n: SensorName) =>
  !(n === 'C' && s.lost) && Math.max(0, s.hours.length - 1) >= LANDS[n]
/** Slot hours the sensors used only for waiting. */
export const heldHours = (s: NightState) =>
  s.hours.reduce((sum, h) => sum + h.slots.filter((x) => x && x !== 'job').length, 0)

const list = (names: readonly string[]) => names.join(' and ')
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

const PARKED: Record<Mode, SensorState> = {
  poke: 'running',
  reschedule: 'up_for_reschedule',
  deferrable: 'deferred',
}

function hour(mode: Mode, s: NightState): Outcome<NightState> | null {
  const t = s.hours.length
  if (t >= HOURS || (waiting(s).length === 0 && s.jobsDone === JOBS)) return null
  const sensors = { ...s.sensors }
  const found: SensorName[] = []
  const missed: SensorName[] = []
  const gaveUp: SensorName[] = []
  let { starts } = s
  for (const n of waiting(s)) {
    const isThere = t >= LANDS[n] && !(n === 'C' && s.lost)
    const seen = isThere && (mode !== 'deferrable' || s.triggerer)
    if (mode === 'reschedule' || t === 0 || (mode === 'deferrable' && seen)) starts++
    if (seen) {
      sensors[n] = 'success'
      found.push(n)
    } else if (t >= TIMEOUT) {
      sensors[n] = 'failed'
      // The scheduler puts a deferred task back on a worker to raise the timeout there.
      if (mode === 'deferrable') starts++
      gaveUp.push(n)
    } else {
      sensors[n] = PARKED[mode]
      if (isThere) missed.push(n)
    }
  }
  const still = SENSORS.filter((n) => sensors[n] === PARKED[mode])
  const holders = mode === 'poke' ? still : []
  const jobs = Math.min(SLOTS - holders.length, JOBS - s.jobsDone)
  const slots = [
    ...holders,
    ...Array<'job'>(jobs).fill('job'),
    ...Array<null>(SLOTS - holders.length - jobs).fill(null),
  ]

  const parts: string[] = []
  if (found.length > 0)
    parts.push(
      mode === 'deferrable'
        ? `File ${list(found)} is there: the trigger fires, and the sensor resumes on a worker for a moment and succeeds.`
        : `The check finds file ${list(found)}. The sensor succeeds${mode === 'poke' ? ' and at last leaves its slot' : ''}.`,
    )
  if (missed.length > 0)
    parts.push(`File ${list(missed)} is there, but no triggerer is running, so nobody notices.`)
  if (gaveUp.length > 0)
    parts.push(
      `Sensor ${list(gaveUp)} has waited ${TIMEOUT} hours, its timeout, and fails. Now somebody gets an alert.`,
    )
  if (still.length > 0) {
    if (mode === 'poke')
      parts.push(`${plural(still.length, 'sensor')} slept in a slot for the whole hour.`)
    else if (mode === 'reschedule')
      parts.push(
        `${plural(still.length, 'sensor')} checked, found nothing and gave the slot back until the next hour.`,
      )
    else if (t === 0)
      parts.push('Each sensor started on a worker, handed its wait to the triggerer and left.')
    else if (s.triggerer && missed.length === 0)
      parts.push(`The triggerer watches ${plural(still.length, 'wait')} in one process.`)
  }
  const where =
    holders.length === 0 ? '' : ` in the other slot${SLOTS - holders.length === 1 ? '' : 's'}`
  parts.push(jobs > 0 ? `${plural(jobs, 'job')} ran${where}.` : 'No job is left to run.')
  return {
    state: {
      ...s,
      sensors,
      starts,
      jobsDone: s.jobsDone + jobs,
      hours: [...s.hours, { slots, watched: mode === 'deferrable' ? still.length : 0 }],
    },
    note: `${clock(t)} to ${clock(t + 1)}. ${parts.join(' ')}`,
  }
}

function step(mode: Mode, s: NightState, e: NightEvent): Outcome<NightState> | null {
  const t = s.hours.length
  switch (e.type) {
    case 'hour':
      return hour(mode, s)
    case 'lose':
      if (s.lost || t > LANDS.C || t === 0) return null
      return {
        state: { ...s, lost: true },
        note: `The partner of file C has a problem: the file will not come tonight. Airflow does not know this. Sensor C goes on waiting until its timeout.`,
      }
    case 'stopTriggerer':
      if (mode !== 'deferrable' || !s.triggerer || t === 0 || waiting(s).length === 0) return null
      return {
        state: { ...s, triggerer: false },
        note: 'The triggerer is stopped. The tasks stay deferred in the database, but nobody checks for their files.',
      }
    case 'startTriggerer':
      if (s.triggerer) return null
      return {
        state: { ...s, triggerer: true },
        note: 'A triggerer is running again. It reads the open triggers from the database and goes on checking.',
      }
  }
}

export function nightMachine(mode: Mode) {
  const base: Machine<NightState, NightEvent> = {
    initial: {
      hours: [],
      sensors: { A: 'scheduled', B: 'scheduled', C: 'scheduled' },
      triggerer: true,
      lost: false,
      jobsDone: 0,
      starts: 0,
    },
    intro: `It is midnight. Three sensors and ${JOBS} jobs are ready, and the workers have ${SLOTS} slots. The files come at 02:00, 04:00 and 06:00.`,
    step: (s, e) => step(mode, s, e),
    next: (s) => (step(mode, s, { type: 'hour' }) ? { type: 'hour' } : null),
  }
  return predictOnce(base, {
    ask: (s, after) => {
      const next = s.hours.length === 0 ? after({ type: 'hour' }) : null
      return (
        next && {
          text: 'no file is there yet. How many jobs run between 00:00 and 01:00?',
          options: ['1 job', '3 jobs', '4 jobs'],
          answer: plural(next.jobsDone, 'job'),
          why:
            mode === 'poke'
              ? 'A poking sensor sleeps inside its slot, so three of the four slots are gone.'
              : 'The waiting sensors hold no slot, so jobs can use all four.',
        }
      )
    },
    decides: (e) => e.type === 'hour',
    place: 'worker slots',
  })
}

const MODE_LINE: Record<Mode, string> = {
  poke: '  mode="poke",  # the default',
  reschedule: '  mode="reschedule",',
  deferrable: '  deferrable=True,',
}

export const code = (mode: Mode) => [
  'S3KeySensor(',
  '  task_id="wait_for_file_c",',
  '  bucket_key="s3://partner/c.csv",',
  '  poke_interval=3600,',
  '  timeout=7 * 3600,',
  MODE_LINE[mode],
  ')',
]

export function codeLines(s: NightState, e: { type: string } | null): number[] {
  if (e?.type === 'lose' || SENSORS.some((n) => s.sensors[n] === 'failed')) return [4]
  return e?.type === 'hour' ? [3, 5] : []
}
