// One shuffle on a cluster of 50 executors × 4 cores = 200 cores. Pick the shuffle data
// size and spark.sql.shuffle.partitions; AQE coalescing merges small partitions but never
// splits big ones. Thresholds are an example rule of thumb, not Spark settings.
export type Data = 'daily' | 'backfill'

export const CORES = 200
export const DATA_GB: Record<Data, number> = { daily: 6, backfill: 600 }
export const PARTITION_STEPS = [50, 200, 1_000, 4_000, 20_000] as const
/** spark.sql.adaptive.advisoryPartitionSizeInBytes default. */
export const ADVISORY_MB = 64
const SPILL_MB = 1_024
const TINY_MB = 8

export interface Sizing {
  partitions: number
  mbPerTask: number
  waves: number
  verdict: 'tiny' | 'ok' | 'spill'
}

export function sizing(data: Data, configured: number, aqe: boolean): Sizing {
  const mb = DATA_GB[data] * 1_024
  let partitions = configured
  if (aqe) {
    // Merge toward the advisory size, but keep at least one partition per core
    // (parallelism first) and never more than were configured.
    const target = Math.max(Math.ceil(mb / ADVISORY_MB), CORES)
    partitions = Math.min(configured, target)
  }
  const mbPerTask = mb / partitions
  return {
    partitions,
    mbPerTask,
    waves: Math.ceil(partitions / CORES),
    verdict: mbPerTask > SPILL_MB ? 'spill' : mbPerTask < TINY_MB ? 'tiny' : 'ok',
  }
}

export function formatMb(mb: number): string {
  if (mb >= 1_024) return `${(mb / 1_024).toFixed(1)} GB`
  if (mb >= 10) return `${Math.round(mb)} MB`
  return `${mb.toFixed(1)} MB`
}

export function note(s: Sizing, aqe: boolean): string {
  if (s.verdict === 'spill')
    return aqe
      ? 'Each task gets more than 1 GB and will likely spill. AQE cannot help: it merges small partitions, it never splits big ones. Raise the partition count.'
      : 'Each task gets more than 1 GB and will likely spill to disk. Raise the partition count.'
  if (s.verdict === 'tiny')
    return 'Each task moves only a few MB, so scheduling and shuffle-file overhead dominate. Lower the count or let AQE coalesce.'
  return aqe
    ? 'Set the count high enough for the biggest day, and AQE merges it down on small days.'
    : 'Task sizes are in a comfortable range for this data size.'
}
