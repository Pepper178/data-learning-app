// Join the 2 TB `orders` table with a dimension of a chosen size on an equality key, on
// 50 executors. Default settings: autoBroadcastJoinThreshold 10 MB, sort-merge preferred.
// Sizes are the estimated sizes Spark sees; timings are left out on purpose.
export const SIZES_MB = [5, 40, 2_000, 40_000, 300_000] as const
export const SIZE_NAMES: Record<number, string> = {
  5: 'products, 5 MB',
  40: 'shipping_rates, 40 MB',
  2_000: 'promotions, 2 GB',
  40_000: 'customers, 40 GB',
  300_000: 'merchants, 300 GB',
}
export const EXECUTORS = 50
export const THRESHOLD_MB = 10
/** spark.sql.maxBroadcastTableSize default: Spark refuses to broadcast a bigger table. */
export const BROADCAST_LIMIT_MB = 8 * 1_024
const ORDERS_MB = 2_000 * 1_024

export type Strategy = 'BroadcastHashJoin' | 'SortMergeJoin' | 'fails'

export interface JoinPlan {
  strategy: Strategy
  shuffledMb: number
  broadcastMb: number
  risk: string
}

export function joinPlan(dimMb: number, hint: boolean): JoinPlan {
  const broadcast = hint || dimMb <= THRESHOLD_MB
  if (broadcast && dimMb > BROADCAST_LIMIT_MB)
    return {
      strategy: 'fails',
      shuffledMb: 0,
      broadcastMb: 0,
      risk: 'Spark refuses to broadcast more than 8 GB (the default spark.sql.maxBroadcastTableSize), and the job fails.',
    }
  if (broadcast)
    return {
      strategy: 'BroadcastHashJoin',
      shuffledMb: 0,
      broadcastMb: dimMb * EXECUTORS,
      risk:
        dimMb > 1_000
          ? 'The driver collects the whole table and each executor builds a hash table of it: out-of-memory errors and broadcast timeouts are likely.'
          : 'orders is not shuffled at all. Each executor gets its own copy of the small side.',
    }
  return {
    strategy: 'SortMergeJoin',
    shuffledMb: ORDERS_MB + dimMb,
    broadcastMb: 0,
    risk: 'Both sides are shuffled by the key and sorted; it scales to any size but moves the whole 2 TB.',
  }
}

export function formatMb(mb: number): string {
  if (mb >= 1_024 * 1_024) return `${(mb / 1_024 / 1_024).toFixed(1)} TB`
  if (mb >= 1_024) return `${(mb / 1_024).toFixed(1)} GB`
  return `${mb} MB`
}
