// Small views for the Learn steps of de9-airflow/06-sensors-and-assets. Sources as in
// airflow-sensor-slots.ts, and for assets (all assets must be updated, several events give one
// run, a failed task records no event):
// https://airflow.apache.org/docs/apache-airflow/stable/authoring-and-scheduling/asset-scheduling.html
import type { Machine } from '../kit/sim'

/** Step 1: one sensor in poke mode, with the default poke_interval of 60 seconds. */
export interface PokeState {
  minutes: number
  landed: boolean
  done: boolean
}
export type PokeEvent = 'minute' | 'land'

export const pokeMachine: Machine<PokeState, PokeEvent> = {
  initial: { minutes: 0, landed: false, done: false },
  intro:
    'The sensor made its first check: no file. Now it sleeps for 60 seconds, still in its slot.',
  step: (s, e) => {
    if (s.done) return null
    if (e === 'land')
      return s.landed
        ? null
        : {
            state: { ...s, landed: true },
            note: 'The file is there. The sensor is asleep, so it finds out at its next check.',
          }
    const minutes = s.minutes + 1
    return s.landed
      ? {
          state: { ...s, minutes, done: true },
          note: `Check ${minutes + 1} finds the file. The sensor succeeds, and its slot is free after ${minutes} min.`,
        }
      : {
          state: { ...s, minutes },
          note: `Check ${minutes + 1}: no file. The check took a moment, the slot was held for all ${minutes} min.`,
        }
  },
  next: () => null,
}

/** Step 2: who keeps the wait when the worker does not. */
export type ParkMode = 'reschedule' | 'deferrable'
export interface ParkState {
  where: 'worker' | 'parked' | 'done'
  landed: boolean
  starts: number
}
export type ParkEvent = 'park' | 'land' | 'wake'

export const parkMachine = (mode: ParkMode): Machine<ParkState, ParkEvent> => ({
  initial: { where: 'worker', landed: false, starts: 1 },
  intro: 'The sensor runs on a worker. It checks once: the file is not there yet.',
  step: (s, e) => {
    const reschedule = mode === 'reschedule'
    if (e === 'park')
      return s.where !== 'worker'
        ? null
        : {
            state: { ...s, where: 'parked' },
            note: reschedule
              ? 'The task process ends and the slot is free. The database keeps the time of the next check.'
              : 'The task hands a trigger to the triggerer and its process ends. The slot is free.',
          }
    if (e === 'land')
      return s.landed || s.where === 'done'
        ? null
        : {
            state: { ...s, landed: true },
            note: reschedule
              ? 'The file is there. Nobody looks until the next check is due.'
              : s.where === 'worker'
                ? 'The file is there, but the task has already checked. The task still has to hand over its wait.'
                : 'The file is there. The trigger checks from inside the triggerer and will see it.',
          }
    if (s.where !== 'parked' || (!reschedule && !s.landed)) return null
    const starts = s.starts + 1
    return s.landed
      ? {
          state: { ...s, where: 'done', starts },
          note: `The task starts on a worker again and succeeds. That was start number ${starts}.`,
        }
      : {
          state: { ...s, where: 'worker', starts },
          note: `The check is due, so the scheduler starts the task again (start ${starts}). Still no file.`,
        }
  },
  next: () => null,
})

/** Step 3: asset events queue up until every asset of the schedule has one. */
export interface AssetState {
  clicks: number
  refunds: number
  /** The events each run of the consumer used. */
  runs: readonly { clicks: number; refunds: number }[]
}
export type AssetEvent = 'clicks' | 'refunds' | 'fail'

export const assetMachine: Machine<AssetState, AssetEvent> = {
  initial: { clicks: 0, refunds: 0, runs: [] },
  intro:
    'conversion_report needs both assets. Let the producing tasks finish and watch the events.',
  step: (s, e) => {
    if (s.runs.length >= 4) return null
    if (e === 'fail')
      return {
        state: { ...s },
        note: 'load_clicks failed. A failed task records no asset event, so nothing changes for conversion_report.',
      }
    const after = { ...s, [e]: s[e] + 1 }
    if (after.clicks > 0 && after.refunds > 0)
      return {
        state: {
          clicks: 0,
          refunds: 0,
          runs: [...s.runs, { clicks: after.clicks, refunds: after.refunds }],
        },
        note: `load_${e} succeeded. Now both assets have an event, so the scheduler starts one run and uses up all waiting events.`,
      }
    const other = e === 'clicks' ? 'refunds' : 'clicks'
    return {
      state: after,
      note:
        after[e] === 1
          ? `load_${e} succeeded and recorded an event for ${e}. The schedule still waits for ${other}.`
          : `${after[e]} events for ${e} wait now. They will go into the same run, once ${other} is updated.`,
    }
  },
  next: () => null,
}
export const ASSET_CODE = [
  '@dag(schedule=(clicks & refunds))',
  'def conversion_report(): ...',
] as const
