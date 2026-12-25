// Data and rules for the small views of the two compute lessons. Checked against
// https://docs.databricks.com/aws/en/compute/serverless/limitations (what serverless refuses),
// https://docs.databricks.com/aws/en/compute/configure (idle time, access modes),
// https://docs.databricks.com/aws/en/jobs/compute (own and shared job clusters) and
// https://docs.databricks.com/aws/en/compute/sql-warehouse/warehouse-behavior (one cluster for
// every 10 concurrent queries on pro and classic, a queue of up to 1,000).
//
// Minutes, start times and DBUs are example numbers, not prices.

/** Start of a classic cluster in the examples. */
export const START_MIN = 5

// --- Compute types -----------------------------------------------------------------------------

/** Lesson 3, step 1: lines of code on classic and on serverless compute. */
export const LINES = {
  count: {
    label: 'Group and count',
    code: ['df.groupBy("country").count()'],
    serverless: true,
    note: 'DataFrame code runs on both, without a change.',
  },
  cache: {
    label: 'Cache a table',
    code: ['spark.sql("CACHE TABLE orders")'],
    serverless: false,
    note: 'Serverless has no CACHE TABLE and raises an error. Remove the line, or write the result as a table.',
  },
  trigger: {
    label: 'Stream every minute',
    code: ['stream.writeStream.trigger(', '  processingTime="1 minute")'],
    serverless: false,
    note: 'Serverless notebooks and jobs take availableNow, not a time interval. Change the trigger and let the job schedule repeat it.',
  },
  scala: {
    label: 'Scala cell',
    code: ['%scala', 'val df = spark.table("orders")'],
    serverless: false,
    note: 'Serverless notebooks run Python and SQL. A JAR task in a job is the way to run Scala there.',
  },
} as const
export type Line = keyof typeof LINES

export interface Period {
  from: number
  to: number
}
/**
 * When compute is on: it starts at the first use and stops after `idle` minutes without one.
 * Times are minutes after midnight. Start time is left out.
 */
export function uptime(uses: readonly number[], length: number, idle: number): Period[] {
  const periods: Period[] = []
  for (const at of uses) {
    const last = periods.at(-1)
    if (last && at <= last.to) last.to = at + length + idle
    else periods.push({ from: at, to: at + length + idle })
  }
  return periods
}
export const minutes = (periods: readonly Period[]) =>
  periods.reduce((sum, p) => sum + p.to - p.from, 0)
export const clock = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/** Lesson 3, step 2: notebook commands of one day, 5 minutes each. */
export const COMMANDS = [9 * 60, 9 * 60 + 25, 10 * 60 + 30, 14 * 60] as const
export const COMMAND_MIN = 5

/** Lesson 3, step 3: load and export need Spark; the task between them runs on a warehouse. */
export interface Slot extends Period {
  what: string
  kind: 'start' | 'work' | 'idle'
}
const TASKS = [
  { name: 'load', min: 10, spark: true },
  { name: 'refresh (on a SQL warehouse)', min: 6, spark: false },
  { name: 'export', min: 10, spark: true },
] as const
export function jobClusters(shared: boolean): { clusters: Slot[][]; end: number } {
  const clusters: Slot[][] = []
  let now = 0
  for (const task of TASKS) {
    const open = clusters.at(-1)
    if (task.spark) {
      if (!open || !shared) {
        clusters.push([
          { from: now, to: now + START_MIN, what: 'starting', kind: 'start' },
          {
            from: now + START_MIN,
            to: now + START_MIN + task.min,
            what: task.name,
            kind: 'work',
          },
        ])
        now += START_MIN + task.min
        continue
      }
      open.push({ from: now, to: now + task.min, what: task.name, kind: 'work' })
    } else if (shared && open) {
      open.push({ from: now, to: now + task.min, what: 'idle', kind: 'idle' })
    }
    now += task.min
  }
  return { clusters, end: now }
}

/** Lesson 3, step 4: the rule of thumb for pro and classic warehouses. */
export const PER_CLUSTER = 10
export function spread(queries: number, maxClusters: number) {
  const clusters = Math.min(maxClusters, Math.ceil(queries / PER_CLUSTER))
  const running = Math.min(queries, clusters * PER_CLUSTER)
  return {
    clusters: Array.from({ length: clusters }, (_, i) =>
      Math.min(PER_CLUSTER, running - i * PER_CLUSTER),
    ),
    queued: queries - running,
  }
}

/** Lesson 3, step 5: 5 machines, 1 DBU per machine and hour in the example. */
export const MACHINES = 5

// --- Picking compute ---------------------------------------------------------------------------

export const NEEDS = [
  'PySpark code',
  'RDD API',
  'Machines in your network',
  'Ready in seconds',
  'Ends with the run',
] as const
export type Need = (typeof NEEDS)[number]

/** Lesson 4, step 1: the needs each compute cannot meet, with the reason. */
export const TYPES: readonly { name: string; cannot: Partial<Record<Need, string>> }[] = [
  {
    name: 'Serverless notebooks and jobs',
    cannot: {
      'RDD API': 'no RDD API',
      'Machines in your network': 'machines in the Databricks account',
    },
  },
  {
    name: 'Classic jobs compute',
    cannot: { 'Ready in seconds': 'takes minutes to start' },
  },
  {
    name: 'All-purpose compute',
    cannot: {
      'Ready in seconds': 'takes minutes to start',
      'Ends with the run': 'waits for its idle timeout',
    },
  },
  {
    name: 'Serverless SQL warehouse',
    cannot: {
      'PySpark code': 'SQL only',
      'RDD API': 'SQL only',
      'Machines in your network': 'machines in the Databricks account',
      'Ends with the run': 'waits for its auto stop',
    },
  },
  {
    name: 'Pro SQL warehouse',
    cannot: {
      'PySpark code': 'SQL only',
      'RDD API': 'SQL only',
      'Ready in seconds': 'takes minutes to start',
      'Ends with the run': 'waits for its auto stop',
    },
  },
]
export const against = (t: (typeof TYPES)[number], needs: ReadonlySet<Need>) =>
  NEEDS.filter((n) => needs.has(n)).flatMap((n) => t.cannot[n] ?? [])[0]

/** Lesson 4, step 2: minutes the machines are on for one run of a 15-minute job. */
export const JOB_MIN = 15
export const jobMinutes = (idle: number) => [
  { name: 'Serverless job', min: JOB_MIN },
  { name: 'Jobs compute', min: START_MIN + JOB_MIN },
  { name: 'All-purpose', min: START_MIN + JOB_MIN + idle },
]

/** Lesson 4, step 3: dashboard queries of one morning, 2 minutes each. */
export const QUERIES = [8 * 60, 8 * 60 + 12, 8 * 60 + 40, 9 * 60 + 35, 11 * 60] as const
export const QUERY_MIN = 2
export const WAREHOUSE_START = { serverless: 'a few seconds', pro: 'about 4 minutes' } as const
export type Warehouse = keyof typeof WAREHOUSE_START

/** Lesson 4, step 4: who can attach. Lan and Minh are in the group etl; An is not. */
export const PEOPLE = ['Lan, group etl', 'Minh, group etl', 'An, group finance'] as const
export const MODES = {
  standard: {
    label: 'Standard',
    in: [true, true, true],
    note: 'Everyone you give permission shares the cluster, and the work of each user is isolated from the others.',
  },
  user: {
    label: 'Dedicated to Lan',
    in: [true, false, false],
    note: 'Only Lan can use this cluster. The rest of the team needs another one, with its own idle time.',
  },
  group: {
    label: 'Dedicated to group etl',
    in: [true, true, false],
    note: 'The members of the group share it, and nobody else can attach.',
  },
} as const
export type Mode = keyof typeof MODES
