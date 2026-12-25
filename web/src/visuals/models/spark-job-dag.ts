// A query on `orders` (2 TB of Parquet, about 16,000 input splits of 128 MB) built one line
// at a time. Transformations only grow the plan; the action at the last step runs it as two
// stages split at the shuffle of the groupBy. AQE merges the 200 configured shuffle
// partitions of the tiny per-country result into one task. Numbers are an example.
export interface Stage {
  name: string
  tasks: number
  ops: string[]
}

export interface DagState {
  code: string[]
  plan: string[]
  ran: boolean
  stages: Stage[]
}

const LINES = [
  { code: 'orders = spark.read.parquet(\n    "orders/")', plan: 'Scan parquet orders' },
  { code: 'paid = orders.filter(\n    F.col("status") == "paid")', plan: 'Filter status = paid' },
  { code: 'small = paid.select(\n    "country", "total")', plan: 'Project country, total' },
  {
    code: 'sums = (small.groupBy("country")\n    .agg(F.sum("total")))',
    plan: 'Aggregate by country',
  },
  { code: 'sums.show(5)', plan: '' },
] as const

export const STEPS = LINES.length
export const INPUT_TASKS = 16_000
export const SHUFFLE_PARTITIONS = 200

export function dagState(step: number): DagState {
  const upTo = LINES.slice(0, step + 1)
  const ran = step >= LINES.length - 1
  return {
    code: upTo.map((l) => l.code),
    plan: upTo.map((l) => l.plan).filter(Boolean),
    ran,
    stages: ran
      ? [
          {
            name: 'Stage 0',
            tasks: INPUT_TASKS,
            ops: ['scan', 'filter', 'project', 'partial sum', 'shuffle write'],
          },
          {
            name: 'Stage 1',
            tasks: 1,
            ops: [`${SHUFFLE_PARTITIONS} shuffle partitions merged by AQE`, 'final sum', 'show 5'],
          },
        ]
      : [],
  }
}

export function totalTasks(s: DagState): number {
  return s.stages.reduce((n, st) => n + st.tasks, 0)
}

export const CAPTIONS = [
  'read.parquet only looks at the file footers for the schema. No data is read yet.',
  'filter is a transformation: Spark adds it to the plan and returns at once.',
  'select is a transformation too. The plan grows; the cluster is still idle.',
  'groupBy needs every row of a country in one task, so the plan now holds a shuffle.',
  'show is an action. Spark optimizes the whole plan and runs it as 2 stages, cut at the shuffle.',
] as const
