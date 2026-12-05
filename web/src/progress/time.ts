// Calendar helpers in the learner's local time zone.

/** YYYY-MM-DD of the local calendar day of `date`. */
export function localDay(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Local midnight `days` calendar days after `date` (DST-safe). */
export function startOfDayPlus(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/** The local day before a YYYY-MM-DD day. */
export function previousDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return localDay(new Date(y ?? 0, (m ?? 1) - 1, (d ?? 1) - 1))
}

export const DAY_MS = 86_400_000
