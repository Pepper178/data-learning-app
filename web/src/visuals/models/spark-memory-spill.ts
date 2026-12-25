// One executor's heap under the unified memory manager (defaults: 300 MB reserved,
// spark.memory.fraction 0.6, spark.memory.storageFraction 0.5). Each running task gets at
// most 1/N of the execution memory, N = running tasks. A sort that needs 2 GB per task
// spills what does not fit. Sizes are an example.
export const HEAP_STEPS_GB = [4, 8, 16, 32] as const
export const CORE_STEPS = [1, 2, 4, 8] as const
export const RESERVED_GB = 0.3
export const FRACTION = 0.6
export const STORAGE_FRACTION = 0.5
export const NEED_PER_TASK_GB = 2
/** Cached `customers` blocks this executor holds when caching is on. */
export const CACHED_GB = 3

export interface Memory {
  unified: number
  user: number
  protectedStorage: number
  cachedKept: number
  evicted: number
  execution: number
  /** Unified memory that neither tasks nor cached blocks use now. */
  free: number
  perTask: number
  spillPerTask: number
}

export function memory(heapGb: number, cores: number, cached: boolean): Memory {
  const usable = heapGb - RESERVED_GB
  const unified = usable * FRACTION
  const user = usable - unified
  const protectedStorage = unified * STORAGE_FRACTION
  const wanted = cached ? CACHED_GB : 0
  const demand = NEED_PER_TASK_GB * cores
  // Execution may take everything except cached blocks inside the protected storage region.
  const maxExecution = unified - Math.min(wanted, protectedStorage)
  const freeWithCache = Math.max(0, unified - Math.min(wanted, unified))
  const execution = Math.min(demand, maxExecution)
  const evicted = Math.max(0, execution - freeWithCache)
  const cachedKept = Math.min(wanted, unified) - evicted
  const perTask = execution / cores
  return {
    unified,
    user,
    protectedStorage,
    cachedKept,
    evicted,
    execution,
    free: Math.max(0, unified - cachedKept - execution),
    perTask,
    spillPerTask: Math.max(0, NEED_PER_TASK_GB - perTask),
  }
}

export function formatGb(gb: number): string {
  if (gb === 0) return '0 GB'
  return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`
}

export function note(m: Memory): string {
  if (m.spillPerTask > 0)
    return `Each sort needs ${NEED_PER_TASK_GB} GB but gets ${formatGb(m.perTask)}, so it writes the rest to local disk and merges it back: slower, but it still finishes.`
  return 'Every task fits its sort in memory, so nothing spills.'
}
