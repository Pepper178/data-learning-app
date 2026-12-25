// Four daily runs of an orders load scheduled at "0 2 * * *" (UTC), with three
// timetables. Checked against Airflow 3.4: a plain cron string is a CronTriggerTimetable
// with a zero-length interval; interval=timedelta(days=1) gives the 24 hours before the
// run; CronDataIntervalTimetable runs once its interval is over.
// Both classes require a timezone.
export type Timetable = 'cron' | 'cron-interval' | 'data-interval'

export const CODE: Record<Timetable, string> = {
  cron: 'schedule="0 2 * * *"',
  'cron-interval': [
    'schedule=CronTriggerTimetable(',
    '    "0 2 * * *", timezone="UTC",',
    '    interval=timedelta(days=1))',
  ].join('\n'),
  'data-interval': ['schedule=CronDataIntervalTimetable(', '    "0 2 * * *", timezone="UTC")'].join(
    '\n',
  ),
}

export interface Run {
  runsAt: string
  interval: string
  empty: boolean
}

const day = (d: number) => `${d} Dec 02:00`

export function runs(t: Timetable): Run[] {
  return [2, 3, 4, 5].map((d) => {
    if (t === 'cron') return { runsAt: day(d), interval: `${day(d)} → ${day(d)}`, empty: true }
    if (t === 'cron-interval')
      return { runsAt: day(d), interval: `${day(d - 1)} → ${day(d)}`, empty: false }
    return { runsAt: day(d + 1), interval: `${day(d)} → ${day(d + 1)}`, empty: false }
  })
}

export function note(t: Timetable): string {
  if (t === 'cron')
    return 'Each run starts at 02:00 and its interval starts and ends at the same moment, so a query filtered by the interval loads nothing. This is the Airflow 3 default for a cron string.'
  if (t === 'cron-interval')
    return 'Each run starts at 02:00 and covers the 24 hours before it: the run on 3 Dec loads 2 Dec 02:00 to 3 Dec 02:00.'
  return 'The Airflow 2 style: the run for an interval starts when the interval is over, so the run for 2 Dec starts at 02:00 on 3 Dec.'
}
