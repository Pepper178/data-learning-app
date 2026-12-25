// Small views for the Learn steps of de9-airflow/02-data-intervals. Sources as in
// airflow-data-intervals.ts; the nights when clocks change were run in Airflow 3.4.1, see also
// https://github.com/apache/airflow/blob/main/airflow-core/src/airflow/timetables/_cron.py

/** Step 1: one hourly run of clickstream, started at different moments. */
export const STARTS = {
  time: { label: 'On time', started: '5 Dec 11:00' },
  late: { label: '40 minutes late', started: '5 Dec 11:40' },
  month: { label: 'Again next month', started: '9 Jan 15:20' },
} as const
export type Start = keyof typeof STARTS

export const TEMPLATE = [
  'WHERE viewed_at >=',
  "  '{{ data_interval_start }}'",
  '  AND viewed_at <',
  "  '{{ data_interval_end }}'",
] as const

const HOUR = {
  data_interval_start: '2026-12-05 10:00:00+00:00',
  data_interval_end: '2026-12-05 11:00:00+00:00',
}

/** What the worker sends to the database: the template with the values of the run filled in. */
export const rendered = (): string[] =>
  TEMPLATE.map((line) =>
    line.replace(/\{\{ (\w+) \}\}/, (_, name: string) => HOUR[name as keyof typeof HOUR]),
  )

/** Step 2: the interval= argument of a trigger timetable, for the run at 06:00 on 5 December. */
export const LENGTHS = { '1': '1 hour', '6': '6 hours', '24': '1 day' } as const
export type Length = keyof typeof LENGTHS

export function intervalOf(length: Length) {
  const start = new Date(Date.UTC(2026, 11, 5, 6 - Number(length)))
  return `${start.getUTCDate()} Dec ${String(start.getUTCHours()).padStart(2, '0')}:00`
}

/** Step 3: cron "30 2 * * *" on nights when the clocks in Paris change. */
export const NIGHTS = {
  normal: { label: 'Normal night', utc: [2026, 5, 9] },
  spring: { label: 'Spring: clocks go forward', utc: [2026, 2, 28] },
  autumn: { label: 'Autumn: clocks go back', utc: [2026, 9, 24] },
} as const
export type Night = keyof typeof NIGHTS
export type Zone = 'Europe/Paris' | 'UTC'

export interface Moment {
  utc: string
  paris: string
  runs: boolean
}

const clock = (d: Date, timeZone: Zone) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d)

/** Half past each hour of the night, and the one moment when the run starts. */
export function night(n: Night, zone: Zone): Moment[] {
  const [y, m, d] = NIGHTS[n].utc
  const hours = [23, 24, 25, 26, 27].map((h) => new Date(Date.UTC(y, m, d, h, 30)))
  const at = hours.map((h) => clock(h, zone))
  // A repeated 02:30 runs the second time; a missing 02:30 runs one hour later on the clock.
  const run = at.includes('02:30') ? at.lastIndexOf('02:30') : at.indexOf('03:30')
  return hours.map((h, i) => ({
    utc: clock(h, 'UTC'),
    paris: clock(h, 'Europe/Paris'),
    runs: i === run,
  }))
}

export function nightNote(n: Night, zone: Zone): string {
  if (zone === 'UTC')
    return 'In UTC the run starts at 02:30 UTC every night. UTC has no clock changes, but the time in Paris moves.'
  if (n === 'spring')
    return 'At 02:00 the clocks jump to 03:00, so 02:30 does not exist. Airflow starts the run at 03:30.'
  if (n === 'autumn')
    return 'At 03:00 the clocks go back to 02:00, so 02:30 comes twice. Airflow starts one run, the second time.'
  return 'One 02:30 in Paris, one run. In summer that is 00:30 UTC.'
}

/**
 * Step 4: which dates of a range a backfill runs. A date without a run gets one; an existing run
 * is cleared and runs again (_handle_clear_run in airflow/models/backfill.py).
 */
export type Behavior = 'none' | 'failed' | 'completed'
export const DATES = [
  { date: '1 Nov', run: 'success' },
  { date: '2 Nov', run: 'failed' },
  { date: '3 Nov', run: 'no run' },
  { date: '4 Nov', run: 'success' },
  { date: '5 Nov', run: 'running' },
] as const
export type Existing = (typeof DATES)[number]['run']

export function reruns(b: Behavior, run: Existing): boolean {
  if (run === 'no run') return true
  if (run === 'running') return false
  return b === 'completed' || (b === 'failed' && run === 'failed')
}

export const backfillCommand = (b: Behavior) => [
  'airflow backfill create \\',
  '  --dag-id inventory_daily \\',
  '  --from-date 2026-11-01 \\',
  '  --to-date 2026-11-06 \\',
  `  --reprocess-behavior ${b}`,
]

export const BEHAVIOR_NOTE: Record<Behavior, string> = {
  none: 'none, the default: only the date without a run gets one.',
  failed: 'failed: the date without a run gets one, and the failed run is cleared and runs again.',
  completed:
    'completed: also the runs that succeeded are cleared and run again. A date whose run is still running is always left alone.',
}

/** Step 5: hours after midnight when tonight's export is ready, and the cron time. */
export const CRON_HOUR = 2
export const hhmm = (h: number) =>
  `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 === 0 ? '00' : '30'}`

export function scheduleNote(ready: number): string {
  if (ready > CRON_HOUR)
    return `The export is ready at ${hhmm(ready)}. The cron run started at ${hhmm(CRON_HOUR)} and read an unfinished file. The asset run started when the export task succeeded.`
  if (ready === CRON_HOUR)
    return 'Ready just in time. Both runs read a finished file, but the cron run had no time to spare.'
  return `The export is ready at ${hhmm(ready)}. Both runs read a finished file; the cron run waited half an hour for nothing.`
}
