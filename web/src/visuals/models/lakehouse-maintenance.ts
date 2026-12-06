// A streaming clickstream table: one commit a minute, about 2 MB per file, 3 GB a day.
// About 1 % of writes fail and leave orphan files. Numbers are an example.
export interface Upkeep {
  compaction: boolean
  expiry: boolean
  orphans: boolean
}

export interface Table {
  dataFiles: number
  snapshots: number
  storageGb: number
  planSeconds: number
}

const COMMITS_PER_DAY = 1_440
const DAY_GB = 3
const COMPACTED_FILES_PER_DAY = 6
const KEEP_DAYS = 5

export function after(weeks: number, u: Upkeep): Table {
  const days = weeks * 7
  const dataFiles = u.compaction ? days * COMPACTED_FILES_PER_DAY : days * COMMITS_PER_DAY
  const commits = days * COMMITS_PER_DAY + (u.compaction ? days : 0)
  const snapshots = u.expiry ? Math.min(commits, KEEP_DAYS * (COMMITS_PER_DAY + 1)) : commits
  // Compaction rewrites data; the small originals stay until their snapshots expire.
  const live = days * DAY_GB
  const superseded = u.compaction ? (u.expiry ? Math.min(days, KEEP_DAYS) * DAY_GB : live) : 0
  const orphanGb = u.orphans ? 0 : days * DAY_GB * 0.01
  const planSeconds = Math.round((0.5 + dataFiles / 20_000 + snapshots / 200_000) * 10) / 10
  return {
    dataFiles,
    snapshots,
    storageGb: Math.round(live + superseded + orphanGb),
    planSeconds,
  }
}
