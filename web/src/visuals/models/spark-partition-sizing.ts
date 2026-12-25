// Sizing the shuffle: 16 rows with 16 different customers, one row standing for 20 MB on a
// daily run and for 1 GB in a backfill, on 4 cores. The cluster itself is in
// spark-cluster.ts, AQE in spark-aqe.ts. The keys are picked so that hash(key) mod n spreads
// them evenly for every n offered: lesson 5 is about keys that do not.
//
// Input splits follow
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/datasources/FilePartition.scala
// repartition and coalesce were run on Spark 4.3.0: RoundRobinPartitioning gives even
// partitions, and Coalesce 1 sits above the join in the same stage.
import type { Machine } from '../kit/sim'

import {
  ADVISORY_MB,
  coalesce,
  SKEW_FACTOR,
  SKEW_THRESHOLD_MB,
  skewThreshold,
  splitSkewed,
  splitTarget,
} from './spark-aqe'
import { CORES, reducePlan, type ClusterConfig } from './spark-cluster'
import { partitionOf } from './spark-hash'

export type Data = 'daily' | 'backfill'
export const ROW_MB: Record<Data, number> = { daily: 20, backfill: 1_024 }
export const TASK_MEMORY_MB = 1_536
export const PARTITION_STEPS = [2, 4, 8, 16] as const
const MOST = 16

/** The first customer ids that fall into 16 different partitions out of 16. */
export const CUSTOMERS: readonly number[] = Array.from({ length: MOST }, (_, p) => {
  let id = 1
  while (partitionOf(id, MOST) !== p) id++
  return id
}).toSorted((a, b) => a - b)

export function config(data: Data, partitions: number, aqe: boolean): ClusterConfig {
  return {
    input: [0, 1, 2, 3].map((m) => CUSTOMERS.filter((_, i) => i % 4 === m)),
    partitions,
    aqe,
    rowMb: ROW_MB[data],
    taskMemoryMb: TASK_MEMORY_MB,
    ask: true,
  }
}

const OPTIONS = {
  all: 'One per shuffle partition',
  cores: `Always ${CORES}, one per core`,
  fewer: 'Fewer: AQE merges some',
} as const

export function prediction(c: ClusterConfig) {
  const tasks = reducePlan(c).length
  const merged = tasks < c.partitions
  return {
    question: `how many reduce tasks will the driver start for ${c.partitions} partitions?`,
    options: Object.values(OPTIONS),
    answer: merged ? OPTIONS.fewer : OPTIONS.all,
    why: merged
      ? `${c.partitions} partitions ran as ${tasks} tasks. In the Spark UI, look for AQEShuffleRead coalesced in the plan.`
      : c.aqe
        ? `All ${c.partitions} were too big to merge. Compare spill and shuffle read per task in the Spark UI, and raise the setting when tasks spill.`
        : `Without AQE the setting is the task count: ${c.partitions}. Cores only decide how many run at once.`,
  }
}

export function code(c: ClusterConfig): string[] {
  return [
    '# spark-defaults.conf',
    `spark.sql.shuffle.partitions  ${c.partitions}`,
    `spark.sql.adaptive.enabled  ${c.aqe}`,
    '',
    '# job.py',
    '(orders',
    '  .groupBy("customer_id")',
    '  .agg(collect_list("order_id"))',
    '  .write.parquet(out))',
  ]
}

// Learn step 1: files become scan partitions.

export type InputKind = 'parquet' | 'gzip' | 'small'
const MAX_PARTITION_MB = 128
const OPEN_COST_MB = 4

export interface InputFiles {
  name: string
  count: number
  mb: number
  splittable: boolean
}
export const INPUT: Record<InputKind, InputFiles> = {
  parquet: { name: 'orders.parquet', count: 1, mb: 600, splittable: true },
  gzip: { name: 'orders.csv.gz', count: 1, mb: 600, splittable: false },
  small: { name: 'orders-*.json', count: 150, mb: 1, splittable: true },
}

export interface ScanPartition {
  files: number
  mb: number
}

/** Next fit: a split joins the open partition while the total stays within the limit. */
export function scanPartitions(f: InputFiles): ScanPartition[] {
  const total = f.count * (f.mb + OPEN_COST_MB)
  const limit = Math.min(MAX_PARTITION_MB, Math.max(OPEN_COST_MB, total / CORES))
  const splits = Array.from({ length: f.count }, () => {
    if (!f.splittable) return [f.mb]
    const pieces = Math.ceil(f.mb / limit)
    return Array.from({ length: pieces }, (_, i) => Math.min(limit, f.mb - i * limit))
  }).flat()
  const partitions: ScanPartition[] = []
  let open: ScanPartition | null = null
  let size = 0
  for (const mb of splits.toSorted((a, b) => b - a)) {
    if (open === null || size + mb > limit) {
      open = { files: 0, mb: 0 }
      partitions.push(open)
      size = 0
    }
    open.files++
    open.mb += mb
    size += mb + OPEN_COST_MB
  }
  return partitions
}

export function splitNote(kind: InputKind): string {
  const n = scanPartitions(INPUT[kind]).length
  if (kind === 'parquet')
    return `The file is cut every ${MAX_PARTITION_MB} MB: ${n} partitions, so ${n} scan tasks can share the work.`
  if (kind === 'gzip')
    return 'A gzip stream can only be read from its start. The file is one partition, and one task reads all 600 MB.'
  return `Each 1 MB file counts as ${1 + OPEN_COST_MB} MB, because opening it costs time too. So a partition closes long before it holds ${MAX_PARTITION_MB} MB: ${n} partitions.`
}

// Learn step 3: repartition and coalesce.

export type Reshape = 'repartition(2)' | 'coalesce(2)' | 'coalesce(1)'
export interface ShapeState {
  op: Reshape | null
  /** Rows per partition, by number. */
  partitions: readonly (readonly number[])[]
  /** Tasks that run the join before the call. */
  joinTasks: number
  moved: boolean
}
const JOINED: readonly (readonly number[])[] = [[1, 2, 3, 4], [5], [6, 7], [8]]
export const JOINED_ROWS = JOINED.flat().length

export const reshapeMachine: Machine<ShapeState, Reshape> = {
  initial: { op: null, partitions: JOINED, joinTasks: 4, moved: false },
  intro:
    'A join left 4 uneven partitions, two on each executor. Reduce them to fewer, then Reset and try another call.',
  step(s, op) {
    if (s.op !== null) return null
    if (op === 'repartition(2)')
      return {
        state: {
          op,
          partitions: [0, 1].map((p) => JOINED.flat().filter((_, i) => i % 2 === p)),
          joinTasks: 4,
          moved: true,
        },
        note: 'A shuffle deals the rows out one by one: 4 and 4. The shuffle ends the join stage, so the join still ran as 4 tasks.',
      }
    if (op === 'coalesce(2)')
      return {
        state: {
          op,
          partitions: [JOINED.slice(0, 2).flat(), JOINED.slice(2).flat()],
          joinTasks: 2,
          moved: false,
        },
        note: 'Neighbours on the same executor are glued together: 5 and 3 rows, no shuffle. No new stage either, so the join itself runs as 2 tasks.',
      }
    return {
      state: { op, partitions: [JOINED.flat()], joinTasks: 1, moved: false },
      note: 'One partition means one task for the whole stage. That includes the join above it: one core works and the others are idle.',
    }
  },
  next: () => null,
}

// Learn step 4: what AQE does with measured sizes.

export type Measured = 'small' | 'even' | 'skew' | 'dimension'
const MEASURED: Record<Measured, readonly number[]> = {
  small: [10, 12, 9, 30, 8, 11, 40, 6],
  even: Array.from({ length: 8 }, () => 3_072),
  skew: [60, 48, 900, 52, 56, 64, 50, 58],
  dimension: [60, 48, 55, 52, 56, 64, 50, 58],
}
export const measured = (m: Measured) => MEASURED[m]
const MAPS = 4

export interface PlannedTask {
  name: string
  from: number
  mb: number
}

export function replan(m: Measured): PlannedTask[] {
  const sizes = MEASURED[m]
  if (m === 'dimension') return []
  if (m === 'skew') {
    const target = splitTarget(sizes)
    return sizes.flatMap((mb, p) => {
      if (mb <= skewThreshold(sizes)) return [{ name: `p${p}`, from: p, mb }]
      const block = mb / MAPS
      return splitSkewed(
        Array.from({ length: MAPS }, () => block),
        target,
      ).map((maps) => ({
        name: `p${p}, from map ${maps.join(', ')}`,
        from: p,
        mb: maps.length * block,
      }))
    })
  }
  return coalesce(sizes, CORES).map((parts) => ({
    name: parts.length === 1 ? `p${parts[0]}` : `p${parts[0]} to p${parts.at(-1)}`,
    from: parts[0] ?? 0,
    mb: parts.reduce((sum, p) => sum + (sizes[p] ?? 0), 0),
  }))
}

export function replanNote(m: Measured): string {
  const n = replan(m).length
  if (m === 'small')
    return `Merged: neighbours are joined while they stay under the target, here 32 MB to keep ${CORES} cores busy. 8 partitions run as ${n} tasks.`
  if (m === 'even')
    return `No change: every partition is far above the ${ADVISORY_MB} MB target. AQE cannot help here; only a higher spark.sql.shuffle.partitions can.`
  if (m === 'skew')
    return `Split: p2 is over ${SKEW_THRESHOLD_MB} MB and over ${SKEW_FACTOR} times the median. Each part reads the output of some of the map tasks, and the other side of the join is read again for each part.`
  return 'New strategy: customers turned out to be 6 MB, under the 10 MB broadcast threshold. Each executor gets a copy, the sort is skipped, and orders is read from the shuffle files already on local disk.'
}
