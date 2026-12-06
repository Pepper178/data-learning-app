// An hourly CronJob that usually takes 20 minutes. The 01:00 run is slow and needs 3 hours.
export type Policy = 'Allow' | 'Forbid' | 'Replace'

export interface Run {
  time: string
  outcome: string
  bad: boolean
}

export interface Night {
  runs: Run[]
  maxConcurrent: number
  skipped: number
  stopped: number
}

export function night(p: Policy): Night {
  if (p === 'Allow')
    return {
      runs: [
        { time: '01:00', outcome: 'runs until 04:00', bad: false },
        { time: '02:00', outcome: 'starts next to 01:00', bad: true },
        { time: '03:00', outcome: 'starts next to 01:00', bad: true },
        { time: '04:00', outcome: 'runs 20 min', bad: false },
      ],
      maxConcurrent: 2,
      skipped: 0,
      stopped: 0,
    }
  if (p === 'Forbid')
    return {
      runs: [
        { time: '01:00', outcome: 'runs until 04:00', bad: false },
        { time: '02:00', outcome: 'skipped', bad: true },
        { time: '03:00', outcome: 'skipped', bad: true },
        { time: '04:00', outcome: 'runs 20 min', bad: false },
      ],
      maxConcurrent: 1,
      skipped: 2,
      stopped: 0,
    }
  return {
    runs: [
      { time: '01:00', outcome: 'stopped at 02:00, unfinished', bad: true },
      { time: '02:00', outcome: 'runs 20 min', bad: false },
      { time: '03:00', outcome: 'runs 20 min', bad: false },
      { time: '04:00', outcome: 'runs 20 min', bad: false },
    ],
    maxConcurrent: 1,
    skipped: 0,
    stopped: 1,
  }
}

export function note(p: Policy): string {
  if (p === 'Allow')
    return 'Allow, the default, starts each run on time, so the slow run overlaps the next ones: they lock the same rows.'
  if (p === 'Forbid')
    return 'Forbid skips runs while one is still going: no overlap, but 02:00 and 03:00 never happen.'
  return 'Replace stops the slow run and starts the new one: no overlap, but the 01:00 work is lost unless the job is idempotent.'
}
