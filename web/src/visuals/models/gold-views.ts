// What each gold object holds after data changes; counts are examples. A view runs its query on
// each read, a materialized view answers from its last refresh, a streaming table processes only
// new input unless FULL (https://docs.databricks.com/aws/en/ldp/streaming-tables).
import type { Machine } from '../kit/sim'

export interface MvState {
  silver: number
  stored: number
}
export type MvEvent = { type: 'order' } | { type: 'refresh' }

export const MV: Machine<MvState, MvEvent> = {
  initial: { silver: 100, stored: 100 },
  intro: 'The materialized view was just refreshed.',
  step: (s, e) => {
    if (e.type === 'order')
      return s.silver >= 160
        ? null
        : {
            state: { ...s, silver: s.silver + 20 },
            note: `A sale of 20 lands in silver. The view shows ${s.silver + 20}; the materialized view still answers ${s.stored}.`,
          }
    return s.stored === s.silver
      ? null
      : {
          state: { ...s, stored: s.silver },
          note: `REFRESH brings the stored result up to date with silver: ${s.silver}.`,
        }
  },
  next: () => null,
}

export interface StreamState {
  files: number
  done: number
  rows: number
  read: number
}
export type StreamEvent = { type: 'file' } | { type: 'refresh'; full: boolean }

export const STREAM: Machine<StreamState, StreamEvent> = {
  initial: { files: 2, done: 2, rows: 2, read: 0 },
  intro: 'Two files are already in the table, one row each.',
  step: (s, e) => {
    if (e.type === 'file')
      return s.files >= 5
        ? null
        : { state: { ...s, files: s.files + 1 }, note: `File ${s.files + 1} lands in the folder.` }
    const read = e.full ? s.files : s.files - s.done
    if (!e.full && read === 0) return null
    return {
      state: { ...s, done: s.files, rows: s.files, read },
      note: e.full
        ? `REFRESH ... FULL reads all ${read} files again.`
        : `REFRESH reads only the ${read} new ${read === 1 ? 'file' : 'files'} and appends.`,
    }
  },
  next: () => null,
}

export const slice = <T extends { region: string }>(rows: readonly T[]) =>
  rows.filter((r) => r.region === 'EU')

export const SILVER = [
  { id: 'o1', region: 'EU' },
  { id: 'o2', region: 'US' },
  { id: 'o3', region: 'EU' },
] as const

export function jobTable(statement: 'INSERT INTO' | 'CREATE OR REPLACE', runs: number): number {
  return statement === 'INSERT INTO' ? SILVER.length * runs : SILVER.length
}
