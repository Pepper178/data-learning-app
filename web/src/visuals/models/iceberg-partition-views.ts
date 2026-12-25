// Small views for the Learn steps of the partitioning lesson. Checked against
// https://iceberg.apache.org/spec/ ("Partition Transforms", "Bucket Transform Details",
// "Appendix B: 32-bit Hash Requirements", "Scan Planning") and
// https://iceberg.apache.org/docs/latest/evolution/ ("Partition evolution").
import type { Machine } from '../kit/sim'

// ---------- Transforms ----------

const rotate = (x: number, bits: number) => (x << bits) | (x >>> (32 - bits))

/** Murmur3 x86 32-bit, seed 0, of a bigint column: the value as 8 little-endian bytes. */
export function hashLong(value: number): number {
  let h = 0
  for (const word of [value >>> 0, Math.floor(value / 2 ** 32) >>> 0]) {
    const k = Math.imul(rotate(Math.imul(word, 0xcc9e2d51), 15), 0x1b873593)
    h = (Math.imul(rotate(h ^ k, 13), 5) + 0xe6546b64) | 0
  }
  h ^= 8
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) | 0
}
export const bucket = (n: number, value: number) => (hashLong(value) & 0x7fffffff) % n

export type TransformId = 'days' | 'hours' | 'bucket' | 'truncate'
interface Transform {
  label: string
  column: string
  rows: readonly (readonly [value: string, partition: string])[]
  note: string
}
const TIMES = ['2026-12-05 09:12', '2026-12-05 09:58', '2026-12-05 21:30', '2026-12-06 00:04']
const CUSTOMERS = [41, 42, 43, 44]
const ZIPS = ['10115', '10117', '10178', '80331']

export const TRANSFORMS: Record<TransformId, Transform> = {
  days: {
    label: 'days(event_time)',
    column: 'event_time',
    rows: TIMES.map((t) => [t, t.slice(0, 10)]),
    note: 'Three rows share the partition of 5 Dec. A filter on one day needs one partition.',
  },
  hours: {
    label: 'hours(event_time)',
    column: 'event_time',
    rows: TIMES.map((t) => [t, t.slice(0, 13).replace(' ', '-')]),
    note: 'The same rows now need three partitions: smaller ones, and more of them.',
  },
  bucket: {
    label: 'bucket(16, customer_id)',
    column: 'customer_id',
    rows: CUSTOMERS.map((c) => [String(c), String(bucket(16, c))]),
    note: 'A hash decides the bucket, so the order of the ids is lost. A lookup of one customer needs one bucket; a range of customers needs them all.',
  },
  truncate: {
    label: 'truncate(4, zip_code)',
    column: 'zip_code',
    rows: ZIPS.map((z) => [z, z.slice(0, 4)]),
    note: 'The first 4 characters are the partition, so 10115 and 10117 are stored together.',
  },
}

// ---------- A filter on the source column ----------

export const DAYS = [3, 4, 5, 6] as const
/** The filter is event_time >= this many hours after 3 Dec, 00:00. */
export function project(hours: number) {
  const day = 3 + Math.floor(hours / 24)
  return {
    from: `2026-12-0${day} ${String(hours % 24).padStart(2, '0')}:00`,
    day,
    /** Rows before the filter's hour are in the first partition too. */
    partial: hours % 24 > 0,
  }
}

// ---------- Partition evolution ----------

export interface EvolveState {
  spec: 'days' | 'hours'
  /** Days written so far, each under the spec of its time. */
  days: readonly { day: number; spec: 'days' | 'hours' }[]
}
export type EvolveEvent = { type: 'alter' } | { type: 'write' }
export const DAY_GB = 80
const LAST_DAY = 8

export const EVOLVE: Machine<EvolveState, EvolveEvent> = {
  initial: {
    spec: 'days',
    days: [
      { day: 4, spec: 'days' },
      { day: 5, spec: 'days' },
    ],
  },
  intro:
    'A query for one hour of a day must read that whole day: 80 GB. Change the spec, then write.',
  step: (s, event) => {
    if (event.type === 'alter') {
      if (s.spec === 'hours') return null
      return {
        state: { ...s, spec: 'hours' },
        note: 'The table has a second spec now, for new files. No file is written or moved, and 4 and 5 Dec stay daily.',
      }
    }
    const day = (s.days.at(-1)?.day ?? 0) + 1
    if (day > LAST_DAY) return null
    return {
      state: { ...s, days: [...s.days, { day, spec: s.spec }] },
      note:
        s.spec === 'hours'
          ? `${day} Dec is written as 24 hourly partitions. A query for one hour of it reads about 3 GB.`
          : `${day} Dec is written with the daily spec, like the days before it.`,
    }
  },
  next: () => null,
}
