// Worked examples for choosing between time-based and data-driven triggers:
// https://docs.databricks.com/aws/en/jobs/triggers
// Arrival times are example values, in hours after midnight.
export type Feed = 'billing' | 'partner'

export const WEEK: Record<Feed, { label: string; hours: number[]; reading: string }> = {
  billing: {
    label: 'billing export',
    hours: [1, 1, 1, 1, 1, 1, 1],
    reading: 'The same time every night. A time can be planned around it.',
  },
  partner: {
    label: 'partner drop',
    hours: [3, 9, 4, 14, 3, 11, 5],
    reading: 'Anywhere from 03:00 to 14:00. Any set time is a guess.',
  },
}

/** What a daily schedule at this hour meets over the week of the partner drop. */
export function scheduleAt(hour: number) {
  const hours = WEEK.partner.hours
  const inTime = hours.filter((h) => h <= hour)
  return {
    missed: hours.length - inTime.length,
    idle: inTime.length === 0 ? 0 : inTime.reduce((n, h) => n + hour - h, 0) / inTime.length,
  }
}
