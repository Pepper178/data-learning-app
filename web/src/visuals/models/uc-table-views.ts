// Small machines for the Learn steps of "Managed and external tables". Sources as in
// managed-vs-external.ts. File counts are examples.
import type { Machine } from '../kit/sim'

export interface UpkeepState {
  optimized: boolean
  job: boolean
}
export type UpkeepEvent = { type: 'optimize' } | { type: 'write' }

export const UPKEEP: Machine<UpkeepState, UpkeepEvent> = {
  initial: { optimized: false, job: false },
  intro: 'An example: two tables with many small files: clicks is managed, raw_clicks is external.',
  step: (s, e) => {
    if (e.type === 'optimize')
      return s.optimized
        ? null
        : {
            state: { ...s, optimized: true },
            note: 'Predictive optimization rewrites the files of the managed table by itself. It does not run on the external one.',
          }
    return s.job
      ? null
      : {
          state: { ...s, job: true },
          note: 'A tool outside Databricks writes into your bucket. You allow that for external data; it should not touch managed storage.',
        }
  },
  next: () => null,
}

export interface DropState {
  dropped: boolean
  listed: boolean
}
export type DropEvent = { type: 'drop' } | { type: 'list' }

export const DROPPED: Machine<DropState, DropEvent> = {
  initial: { dropped: false, listed: false },
  intro: 'web_logs is an external table over 12 files in your bucket.',
  step: (s, e) => {
    if (e.type === 'drop')
      return s.dropped
        ? null
        : {
            state: { ...s, dropped: true },
            note: 'The catalog entry is gone. The 12 files are exactly where they were.',
          }
    return !s.dropped || s.listed
      ? null
      : {
          state: { ...s, listed: true },
          note: 'The dropped table is listed, so UNDROP TABLE can still bring it back.',
        }
  },
  next: () => null,
}
