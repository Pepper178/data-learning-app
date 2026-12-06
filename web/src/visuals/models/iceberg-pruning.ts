// 30 days of clickstream in 9,000 files. Partitioned, each day has 300 files. Without
// partitions the table was loaded in one bulk backfill, so every file holds rows of every
// day. The query asks for one day and one user. Counts are an example.
export const DAYS = 30
export const FILES_PER_DAY = 300

export function filesOpened(partitioned: boolean, sorted: boolean): number {
  if (partitioned) return sorted ? 1 : FILES_PER_DAY
  // Without partitions every file spans all days. A global sort by user_id still puts one
  // user's rows together, in one file.
  return sorted ? 1 : DAYS * FILES_PER_DAY
}

export function note(partitioned: boolean, sorted: boolean): string {
  if (partitioned && sorted)
    return 'Partition pruning keeps one day, and sorted files give each a narrow user_id range: one file holds user 42.'
  if (partitioned)
    return 'Partition pruning keeps one day, but rows are in random order, so every file spans all user ids: all 300 are opened.'
  if (sorted)
    return 'A global sort by user_id puts user 42 in one file even without partitions, but a query for one day alone would still open all 9,000 files.'
  return 'No partitions and random order: every file spans all days and all users, so all 9,000 are opened.'
}
