// Write 30 days of `clickstream` (90 GB, 3 GB a day) with partitionBy("event_date").
// The input arrives in 400 tasks and every task holds rows of every day. Numbers are an
// example.
export type Layout = 'as-is' | 'by-date' | 'by-date-capped'

export const DAYS = 30
export const TASKS = 400
export const DAY_MB = 3 * 1_024
/** Rows per day and the cap set with maxRecordsPerFile in the third layout. */
export const ROWS_PER_DAY = 30_000_000
export const MAX_RECORDS = 5_000_000

export const CODE: Record<Layout, string> = {
  'as-is': 'df.write.partitionBy("event_date").parquet(out)',
  'by-date': 'df.repartition("event_date").write.partitionBy("event_date").parquet(out)',
  'by-date-capped':
    'df.repartition("event_date").write.option("maxRecordsPerFile", 5_000_000).partitionBy("event_date").parquet(out)',
}

export interface Write {
  writeTasks: number
  files: number
  filesPerDay: number
  mbPerFile: number
}

export function write(layout: Layout): Write {
  if (layout === 'as-is')
    return { writeTasks: TASKS, files: TASKS * DAYS, filesPerDay: TASKS, mbPerFile: DAY_MB / TASKS }
  const perDay = layout === 'by-date' ? 1 : Math.ceil(ROWS_PER_DAY / MAX_RECORDS)
  return { writeTasks: DAYS, files: DAYS * perDay, filesPerDay: perDay, mbPerFile: DAY_MB / perDay }
}

export function formatMb(mb: number): string {
  if (mb >= 1_024) return `${(mb / 1_024).toFixed(1)} GB`
  return `${Math.round(mb)} MB`
}

export function note(layout: Layout): string {
  if (layout === 'as-is')
    return 'Each of the 400 tasks holds rows of all 30 days, so each writes one small file into every day folder: 12,000 files of about 8 MB.'
  if (layout === 'by-date')
    return 'The shuffle puts each day in one task, so each folder gets one 3 GB file. Only 30 tasks do the work, so the write is slow.'
  return 'maxRecordsPerFile splits each day into 6 files of about 512 MB. Still 30 busy tasks, but readers get many right-sized files.'
}
