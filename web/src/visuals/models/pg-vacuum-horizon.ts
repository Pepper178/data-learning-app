// inventory: 2 million rows of about 150 bytes (300 MB), 1 million updates an hour, and
// autovacuum once an hour. An open transaction holds the xmin horizon at the hour it began.
export const ROWS = 2_000_000
export const TUPLE_BYTES = 150
export const UPDATES_PER_HOUR = 1_000_000
export const MAX_HOURS = 12

const MB = 1_000_000

export interface HorizonState {
  /** Dead tuples per past hour, and whether vacuum could remove them. */
  hours: readonly { hour: number; removed: boolean }[]
  kept: number
  removed: number
  tableBytes: number
}

export function horizonState(hours: number, blocked: boolean): HorizonState {
  const list = Array.from({ length: hours }, (_, i) => ({ hour: i + 1, removed: !blocked }))
  const kept = blocked ? hours * UPDATES_PER_HOUR : 0
  const removed = blocked ? 0 : hours * UPDATES_PER_HOUR
  // Freed space is reused, so without a blocker the table stops at one hour of dead tuples.
  const deadSpace = blocked ? kept : Math.min(hours, 1) * UPDATES_PER_HOUR
  return { hours: list, kept, removed, tableBytes: (ROWS + deadSpace) * TUPLE_BYTES }
}

export function formatCount(n: number): string {
  if (n === 0) return '0'
  return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)} M`
}

export function formatSize(bytes: number): string {
  return bytes >= 1000 * MB
    ? `${(bytes / (1000 * MB)).toFixed(2)} GB`
    : `${Math.round(bytes / MB)} MB`
}

export function note(hours: number, blocked: boolean): string {
  if (hours === 0) return 'No updates yet. Move the slider to let time pass.'
  return blocked
    ? `A Repeatable Read session has been idle in transaction for ${hours} h. Its snapshot might still need any version since hour 0, so vacuum runs but removes nothing, and the table keeps growing.`
    : `Each hourly vacuum removes the dead tuples from the hour before. New versions reuse the freed space, so the table stays near ${formatSize(horizonState(1, false).tableBytes)}.`
}
