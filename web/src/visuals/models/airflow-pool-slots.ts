// Three DAGs each have 12 ready tasks that query the orders Postgres replica through the
// pool postgres_orders. A task is queued only if every limit has room.
export const DAGS = 3
export const READY = 12

export interface Limits {
  pool: number
  maxActiveTasks: number
  parallelism: number
}

export interface Result {
  running: number
  waiting: number
  limit: string
}

export function fill(l: Limits): Result {
  const perDag = Math.min(READY, l.maxActiveTasks)
  const byDags = perDag * DAGS
  const running = Math.min(byDags, l.pool, l.parallelism)
  const total = READY * DAGS
  let limit = 'none: every task runs'
  if (running < total) {
    if (running === l.pool && l.pool <= Math.min(byDags, l.parallelism)) limit = 'the pool'
    else if (running === l.parallelism && l.parallelism <= byDags) limit = 'parallelism'
    else limit = 'max_active_tasks'
  }
  return { running, waiting: total - running, limit }
}
