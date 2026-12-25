// Worked examples for the trigger lesson.
// Quartz cron fields and schedules: https://docs.databricks.com/aws/en/jobs/scheduled
// Minimum time between triggers: https://docs.databricks.com/aws/en/jobs/file-arrival-triggers
// Grants a table update trigger needs: https://docs.databricks.com/aws/en/jobs/trigger-table-update
// Continuous jobs restart; by default the whole job is retried, with exponential backoff:
// https://docs.databricks.com/aws/en/jobs/continuous
import type { Machine } from '../kit/sim'

export type Cron = 'four' | 'friday' | 'quarter'

/** Seconds, minutes, hours, day of month, month, day of week. */
export const CRONS: Record<
  Cron,
  { label: string; fields: string[]; means: string[]; next: string }
> = {
  four: {
    label: 'every 4 hours',
    fields: ['0', '0', '0/4', '*', '*', '?'],
    means: ['second 0', 'minute 0', 'hours 0, 4, 8 ...', 'every day', 'every month', 'not set'],
    next: '00:00, 04:00, 08:00',
  },
  friday: {
    label: 'Fridays late',
    fields: ['0', '45', '23', '?', '*', 'FRI'],
    means: ['second 0', 'minute 45', 'hour 23', 'not set', 'every month', 'Fridays'],
    next: 'Friday 23:45, then a week later',
  },
  quarter: {
    label: 'month start',
    fields: ['0', '30', '5', '1', '*', '?'],
    means: ['second 0', 'minute 30', 'hour 5', 'day 1', 'every month', 'not set'],
    next: '05:30 on the 1st of each month',
  },
}

/** File uploads, in minutes. */
export const UPLOADS = [0, 2, 3, 8, 9, 17]

/** The minutes at which runs start, with at most one run per `gap` minutes. */
export function spaced(uploads: readonly number[], gap: number): number[] {
  const runs: number[] = []
  let waiting: number | null = null
  for (let m = 0; m <= 60; m++) {
    if (uploads.includes(m) && waiting === null) waiting = m
    const last = runs.at(-1)
    if (waiting !== null && (last === undefined || m >= last + gap)) {
      runs.push(m)
      waiting = null
    }
  }
  return runs
}

export interface Loop {
  run: number
  failures: number
}
export type LoopEvent = { type: 'end' } | { type: 'fail' }

export const CONTINUOUS: Machine<Loop, LoopEvent> = {
  initial: { run: 1, failures: 0 },
  intro: 'Run 1 of a continuous job is active.',
  step: (s, event) => {
    if (s.run >= 6) return null
    if (event.type === 'end')
      return {
        state: { run: s.run + 1, failures: 0 },
        note: `Run ${s.run} ends and run ${s.run + 1} starts, with nobody asking for it.`,
      }
    return {
      state: { run: s.run + 1, failures: s.failures + 1 },
      note:
        s.failures === 0
          ? 'The run fails. The job starts a new run after a short wait.'
          : 'It fails again. The wait before the next run is longer: exponential backoff.',
    }
  },
  next: () => null,
}
