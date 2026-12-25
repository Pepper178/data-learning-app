// What adaptive query execution does with the measured sizes of the shuffle partitions.
// Ported from Spark's source, with the default settings:
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/adaptive/ShufflePartitionsUtil.scala
// (coalescePartitions, splitSizeListByTargetSize), CoalesceShufflePartitions.scala and
// OptimizeSkewedJoin.scala next to it. Sizes are in MB.

/** spark.sql.adaptive.advisoryPartitionSizeInBytes */
export const ADVISORY_MB = 64
/** spark.sql.adaptive.coalescePartitions.minPartitionSize */
export const MIN_PARTITION_MB = 1
/** spark.sql.adaptive.skewJoin.skewedPartitionFactor and ...ThresholdInBytes */
export const SKEW_FACTOR = 5
export const SKEW_THRESHOLD_MB = 256

const sum = (sizes: readonly number[]) => sizes.reduce((a, b) => a + b, 0)

/** The size AQE merges toward: 64 MB, or less when that would leave cores without a task. */
export function mergeTarget(sizes: readonly number[], cores: number): number {
  return Math.max(Math.min(Math.ceil(sum(sizes) / cores), ADVISORY_MB), MIN_PARTITION_MB)
}

/** Neighbouring partitions merged into tasks: each task is the list of partitions it reads. */
export function coalesce(sizes: readonly number[], cores: number): number[][] {
  const target = mergeTarget(sizes, cores)
  const tasks: number[][] = []
  let group: number[] = []
  let size = 0
  let last = 0
  sizes.forEach((mb, p) => {
    if (group.length === 0 || size + mb <= target) {
      group.push(p)
      size += mb
    } else if (size >= MIN_PARTITION_MB) {
      tasks.push(group)
      last = size
      group = [p]
      size = mb
    } else if (last > 0 && last < mb) {
      // Too small to stand alone: joins the smaller neighbour, here the one before.
      tasks.at(-1)?.push(...group)
      last += size
      group = [p]
      size = mb
    } else {
      group.push(p)
      size += mb
    }
  })
  if (size < MIN_PARTITION_MB && last > 0) tasks.at(-1)?.push(...group)
  else tasks.push(group)
  return tasks
}

export function median(sizes: readonly number[]): number {
  const s = sizes.toSorted((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  const upper = s[mid] ?? 0
  return s.length % 2 === 1 ? upper : ((s[mid - 1] ?? 0) + upper) / 2
}

/** A join partition above this size is skewed: over 256 MB and over 5 times the median. */
export function skewThreshold(sizes: readonly number[]): number {
  return Math.max(SKEW_THRESHOLD_MB, median(sizes) * SKEW_FACTOR)
}

/** The size AQE splits a skewed partition toward. */
export function splitTarget(sizes: readonly number[]): number {
  const limit = skewThreshold(sizes)
  const normal = sizes.filter((mb) => mb <= limit)
  return Math.max(ADVISORY_MB, normal.length > 0 ? sum(normal) / normal.length : 0)
}

/**
 * Splits one skewed partition between map outputs: each task reads the blocks of a range of
 * map tasks, given by their indexes. One block is never cut, so one map task gives one part.
 */
export function splitSkewed(blocks: readonly number[], target: number): number[][] {
  const parts: { maps: number[]; mb: number }[] = []
  let current: { maps: number[]; mb: number } = { maps: [], mb: 0 }
  const close = () => {
    const previous = parts.at(-1)
    const tiny = target * 0.2
    if (
      previous &&
      (previous.mb + current.mb < target * 1.2 || current.mb < tiny || previous.mb < tiny)
    ) {
      previous.maps.push(...current.maps)
      previous.mb += current.mb
    } else parts.push(current)
  }
  blocks.forEach((mb, map) => {
    if (map > 0 && current.mb + mb > target) {
      close()
      current = { maps: [map], mb }
    } else {
      current.maps.push(map)
      current.mb += mb
    }
  })
  close()
  return parts.map((p) => p.maps)
}
