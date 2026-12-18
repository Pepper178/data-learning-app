// Matching a workload to Databricks compute. Simplified from the Databricks compute docs:
// serverless SQL warehouses start in seconds and serve many SQL users; serverless notebooks
// and jobs support only Spark Connect APIs (no RDD API); classic all-purpose compute is for
// interactive work and stops after an idle timeout; classic jobs compute is created for a job
// run and ends with it. "Fit" is a teaching judgement, not a Databricks rule.
export type Workload = 'etl' | 'adhoc' | 'rdd'
export type Compute = 'warehouse' | 'serverless' | 'allpurpose' | 'jobs'
export type Verdict = 'good fit' | 'works, not ideal' | 'does not fit'

export interface Check {
  id: string
  label: string
  ok: boolean
  why: string
}

export interface Result {
  checks: Check[]
  verdict: Verdict
}

export const WORKLOADS: Record<Workload, string> = {
  etl: 'Nightly PySpark job that rebuilds daily_sales',
  adhoc: '30 analysts running ad hoc SQL all day',
  rdd: 'Nightly job whose notebook calls orders.rdd.map(...)',
}

export function code(w: Workload): string[] {
  if (w === 'etl')
    return [
      'orders = spark.table("main.sales.orders")',
      '(orders.groupBy("order_date", "country")',
      '   .agg(F.sum("amount").alias("sales"))',
      '   .write.mode("overwrite")',
      '   .saveAsTable("main.sales.daily_sales"))',
    ]
  if (w === 'adhoc')
    return [
      'SELECT merchant_id, sum(amount) AS sales',
      'FROM main.sales.orders',
      'WHERE order_date >= current_date() - 7',
      'GROUP BY merchant_id',
      'ORDER BY sales DESC LIMIT 20;',
    ]
  return [
    'orders = spark.table("main.sales.orders")',
    'pairs = orders.rdd.map(',
    '    lambda r: (r.country, r.amount))',
    'totals = pairs.reduceByKey(lambda a, b: a + b)',
    'totals.collect()',
  ]
}

function language(w: Workload, c: Compute): Check {
  if (c === 'warehouse' && w !== 'adhoc')
    return {
      id: 'lang',
      label: 'Runs this code',
      ok: false,
      why: 'A SQL warehouse runs SQL only, not a PySpark notebook',
    }
  if (c === 'serverless' && w === 'rdd')
    return {
      id: 'lang',
      label: 'Runs this code',
      ok: false,
      why: 'Serverless supports Spark Connect APIs only; the RDD API fails',
    }
  return {
    id: 'lang',
    label: 'Runs this code',
    ok: true,
    why: 'This compute runs the code as written',
  }
}

function start(w: Workload, c: Compute): Check {
  const fast = c === 'warehouse' || c === 'serverless'
  const matters = w === 'adhoc'
  return {
    id: 'start',
    label: 'Starts fast enough',
    ok: fast || !matters,
    why: fast
      ? 'Serverless compute is ready in seconds'
      : matters
        ? 'Classic compute takes minutes to start, and analysts wait each morning'
        : 'Classic compute takes minutes to start; a nightly job does not mind',
  }
}

function shared(w: Workload, c: Compute): Check {
  if (w !== 'adhoc')
    return {
      id: 'share',
      label: 'Serves the users',
      ok: true,
      why: 'One job or one engineer uses it',
    }
  if (c === 'jobs')
    return {
      id: 'share',
      label: 'Serves the users',
      ok: false,
      why: 'Jobs compute belongs to one job run; analysts cannot attach to it',
    }
  if (c === 'warehouse')
    return {
      id: 'share',
      label: 'Serves the users',
      ok: true,
      why: 'A warehouse queues and scales out for many concurrent SQL users',
    }
  if (c === 'serverless')
    return {
      id: 'share',
      label: 'Serves the users',
      ok: true,
      why: 'Each analyst can open a serverless notebook, but SQL editors and BI tools connect to SQL warehouses',
    }
  return {
    id: 'share',
    label: 'Serves the users',
    ok: true,
    why: 'Several users can share it, but it is sized for a few people, not 30',
  }
}

function stops(w: Workload, c: Compute): Check {
  if (c === 'jobs')
    return {
      id: 'stop',
      label: 'Stops when not needed',
      ok: true,
      why: 'Jobs compute ends with the run',
    }
  if (c === 'allpurpose' && w === 'etl')
    return {
      id: 'stop',
      label: 'Stops when not needed',
      ok: false,
      why: 'All-purpose compute stays up until its idle timeout after the job ends',
    }
  return {
    id: 'stop',
    label: 'Stops when not needed',
    ok: true,
    why:
      c === 'allpurpose'
        ? 'It stops after its idle timeout'
        : 'Serverless compute stops on its own when idle',
  }
}

export function judge(w: Workload, c: Compute): Result {
  const checks = [language(w, c), start(w, c), shared(w, c), stops(w, c)]
  const hard = checks[0]?.ok === false || (w === 'adhoc' && c === 'jobs')
  const verdict: Verdict = hard
    ? 'does not fit'
    : checks.every((k) => k.ok) && !(w === 'adhoc' && (c === 'allpurpose' || c === 'serverless'))
      ? 'good fit'
      : 'works, not ideal'
  return { checks, verdict }
}
