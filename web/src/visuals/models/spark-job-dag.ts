// A small job on `orders`, run line by line: transformations only grow the plan, and each
// action starts a job whose stages and tasks run on the cluster of spark-cluster.ts. Run on
// Spark 4.3.0 with the same shape: collect() then write() ran the scan stage twice; with
// persist() the write ran only its own 2 tasks; an executor's copy of a Python variable never
// came back, an accumulator did; the bad cast failed at the action.
// https://spark.apache.org/docs/latest/rdd-programming-guide.html (lazy, closures, persist)
//
// AQE is off here, so one action is one job. With AQE each stage is submitted as its own job.
import type { Machine } from '../kit/sim'

import {
  clusterMachine,
  EXECUTORS,
  plural,
  running,
  type ClusterConfig,
  type ClusterEvent,
  type ClusterState,
} from './spark-cluster'

export const CLUSTER: ClusterConfig = {
  input: [
    ['VN', 'SG', 'VN'],
    ['TH', 'VN', 'ID'],
    ['SG', 'SG', 'VN'],
    ['ID', 'TH', 'VN'],
  ],
  partitions: 2,
  aqe: false,
  rowMb: 1,
  taskMemoryMb: 1_024,
  combine: true,
}
const cluster = clusterMachine(CLUSTER)
const ALL_TASKS = CLUSTER.input.length + CLUSTER.partitions

export interface Line {
  code: readonly string[]
  /** What it adds to the plan. */
  plan?: string
  action?: 'collect' | 'write'
  note: string
}

export function program(persist: boolean): Line[] {
  return [
    {
      code: ['orders = spark.read.parquet(', '  "orders/")'],
      plan: 'Scan orders',
      note: 'read.parquet looks at a file footer to learn the columns. No task has read any rows of the table.',
    },
    {
      code: ['paid = orders.filter(', '  F.col("status") == "paid")'],
      plan: 'Filter status = paid',
      note: 'filter is a transformation. The driver adds it to the plan and returns at once.',
    },
    {
      code: ['totals = (paid.groupBy("country")', '  .count())'],
      plan: 'Count per country',
      note: 'Still a transformation. This one needs all rows of a country in one task, so it will cut the job in two stages.',
    },
    ...(persist
      ? [
          {
            code: ['totals.persist()'],
            plan: 'Keep the result',
            note: 'persist is lazy too. It only marks totals: the next action that computes it will also keep it.',
          },
        ]
      : []),
    {
      code: ['rows = totals.collect()'],
      action: 'collect' as const,
      note: `collect is an action. The driver turns the plan into a job: ${CLUSTER.input.length} map tasks, one per input partition, then ${CLUSTER.partitions} reduce tasks.`,
    },
    {
      code: ['totals.write.parquet("totals/")'],
      action: 'write' as const,
      note: persist
        ? `write is a second action. totals is in the cache of the executors, so ${CLUSTER.partitions} tasks read it from there.`
        : 'write is a second action. Nothing kept totals, so its job starts again at the files of orders.',
    },
  ]
}

export interface JobState {
  /** Lines that have run. */
  line: number
  /** The job of the last action; null while nothing has run. */
  job: ClusterState | null
  /** The job reads the cache, not the shuffle files. */
  cached: boolean
  /** Task starts of earlier jobs. */
  before: number
  jobs: number
  prediction?: string | null
}
export type JobEvent =
  | { type: 'line' }
  | { type: 'cluster'; event: ClusterEvent }
  | { type: 'predict'; value: string | null }

export const LAUNCH_LOSS: JobEvent = { type: 'cluster', event: { type: 'lose' } }
export const LAUNCH_JOIN: JobEvent = { type: 'cluster', event: { type: 'join' } }

const starts = (c: ClusterState | null) => (c?.tasks ?? []).reduce((n, t) => n + t.attempts, 0)
export const tasksRun = (s: JobState) => s.before + starts(s.job)
export const jobDone = (s: JobState) => s.job !== null && cluster.next(s.job) === null

export function jobMachine(persist: boolean): Machine<JobState, JobEvent> {
  const lines = program(persist)
  const asks = (s: JobState) => jobDone(s) && lines[s.line]?.action === 'write'
  return {
    initial: { line: 0, job: null, cached: false, before: 0, jobs: 0 },
    intro: 'Press Forward to run job.py line by line. Watch which lines give the executors work.',
    step(s, e) {
      switch (e.type) {
        case 'predict':
          if (!asks(s) || s.prediction !== undefined) return null
          return {
            state: { ...s, prediction: e.value },
            note: 'Step forward and count the tasks of the second action.',
          }
        case 'line': {
          const line = lines[s.line]
          if (!line || (s.job && !jobDone(s)) || (asks(s) && s.prediction === undefined))
            return null
          if (!line.action) return { state: { ...s, line: s.line + 1 }, note: line.note }
          const cached = persist && s.jobs > 0
          const fresh = { ...cluster.initial, alive: s.job?.alive ?? EXECUTORS }
          return {
            state: {
              ...s,
              line: s.line + 1,
              jobs: s.jobs + 1,
              before: tasksRun(s),
              cached,
              job: cached ? readCache(fresh) : fresh,
            },
            note: line.note,
          }
        }
        case 'cluster': {
          if (!s.job) return null
          // What losing cached blocks does belongs to the memory lesson.
          if (e.event.type === 'lose' && persist && s.jobs > (jobDone(s) ? 0 : 1)) return null
          const after = cluster.step(s.job, e.event)
          if (!after) return null
          const state = { ...s, job: after.state }
          if (s.cached && e.event.type === 'launch')
            return {
              state,
              note: 'Each task runs where its cached partition is, and reads it from memory. No scan, no shuffle.',
            }
          if (jobDone(state) && e.event.type === 'finish')
            return {
              state,
              note:
                lines[s.line - 1]?.action === 'collect'
                  ? `The job is done after ${plural(starts(after.state), 'task')}. The executors send the 4 result rows to the driver, which now holds them in rows.`
                  : `The job is done after ${plural(starts(after.state), 'task')}. Each task wrote its own file to totals/. No rows went to the driver.`,
            }
          return { ...after, state }
        }
      }
    },
    next(s) {
      const inside = s.job && cluster.next(s.job)
      if (inside) return { type: 'cluster', event: inside }
      if (s.line >= lines.length || (asks(s) && s.prediction === undefined)) return null
      return { type: 'line' }
    },
  }
}

/** The second job when totals is persisted: one task per cached partition. */
function readCache(fresh: ClusterState): ClusterState {
  const reduce = Array.from({ length: CLUSTER.partitions }, (_, i) => ({
    id: `task ${i}`,
    kind: 'reduce' as const,
    reads: [i],
    status: 'waiting' as const,
    on: null,
    core: 0,
    attempts: 0,
  }))
  return { ...fresh, planned: true, tasks: reduce }
}

/** The stages of the running job, with what each one does. */
export function stagesOf(s: JobState): { name: string; ops: string; running: boolean }[] {
  if (!s.job) return []
  const last = s.jobs === 1 ? 'send the rows to the driver' : 'write the files'
  const on = (kind: 'map' | 'reduce') =>
    s.job !== null && running(s.job).some((t) => t.kind === kind)
  return s.cached
    ? [{ name: 'Stage 1', ops: `read cached totals, ${last}`, running: on('reduce') }]
    : [
        { name: 'Stage 1', ops: 'scan, filter, count per task', running: on('map') },
        { name: 'Stage 2', ops: `add up the counts, ${last}`, running: on('reduce') },
      ]
}

const OPTIONS = {
  none: 'None: the driver has rows',
  reduce: `Only ${CLUSTER.partitions}`,
  all: `All ${ALL_TASKS} again`,
} as const

export function prediction(persist: boolean) {
  return {
    question: 'how many tasks will the write action run?',
    options: Object.values(OPTIONS),
    answer: persist ? OPTIONS.reduce : OPTIONS.all,
    why: persist
      ? 'persist kept the partitions of totals on the executors. Look for InMemoryTableScan in the plan.'
      : 'Each action runs the plan from the files. If the Spark UI shows the same scan twice, persist what both actions need.',
  }
}

// Learn step 1: what comes back to the driver.

export const DRIVER_MB = 2_048
export const PART_MB = 900
export const PARTS = [0, 1, 2, 3] as const
export interface ResultState {
  asked: 'count' | 'collect' | null
}
export const resultMachine: Machine<ResultState, 'count' | 'collect'> = {
  initial: { asked: null },
  intro: `The executors hold the rows of orders, ${PART_MB} MB in each partition. The driver holds only the plan.`,
  step: (s, asked) =>
    s.asked
      ? null
      : {
          state: { asked },
          note:
            asked === 'count'
              ? 'Every task counts its own partition and sends back one number. The driver adds them up.'
              : 'collect copies every row into one process. 3.5 GB do not fit in 2 GB: OutOfMemoryError in the driver log. By default spark.driver.maxResultSize, 1 GB, stops such a job first.',
        },
  next: () => null,
}

// Learn step 2: a bad cast shows up at the action.

export type LazyEvent = 'filter' | 'cast' | 'show'
export interface LazyState {
  plan: readonly string[]
  result: 'none' | 'rows' | 'error'
}
export const lazyMachine: Machine<LazyState, LazyEvent> = {
  initial: { plan: ['Scan orders'], result: 'none' },
  intro: 'One row of orders has the amount "n/a". Add steps to the plan, then call show().',
  step(s, e) {
    if (s.result !== 'none') return null
    if (e === 'show')
      return s.plan.includes('Cast amount to decimal')
        ? {
            state: { ...s, result: 'error' },
            note: 'show() is an action, so now the cast meets the rows, and "n/a" fails with CAST_INVALID_INPUT. The error comes from the cast, but the traceback points at show().',
          }
        : {
            state: { ...s, result: 'rows' },
            note: 'show() is an action: Spark optimizes the whole plan and runs it.',
          }
    const step = e === 'filter' ? 'Filter status = paid' : 'Cast amount to decimal'
    if (s.plan.includes(step)) return null
    return {
      state: { ...s, plan: [...s.plan, step] },
      note:
        e === 'filter'
          ? 'It returns at once. The plan is one step longer, and no row was read.'
          : 'It returns at once, without an error: no row was read, so nobody has seen "n/a" yet.',
    }
  },
  next: () => null,
}

// Learn step 3: a plan cut at its shuffles.

/** 2 TB in splits of 128 MB. */
export const SCAN_TASKS = (2 * 1_024 * 1_024) / 128
export const SHUFFLE_TASKS = 200
export type Query = 'filter' | 'group' | 'join'
export const QUERIES: Record<
  Query,
  { label: string; stages: { ops: string; tasks: number }[]; note: string }
> = {
  filter: {
    label: 'filter, write',
    stages: [{ ops: 'scan orders, filter, write', tasks: SCAN_TASKS }],
    note: 'No step needs rows from another partition, so everything is one stage.',
  },
  group: {
    label: 'filter, groupBy, write',
    stages: [
      { ops: 'scan orders, filter, partial count', tasks: SCAN_TASKS },
      { ops: 'add up the counts, write', tasks: SHUFFLE_TASKS },
    ],
    note: 'groupBy moves rows by key: one shuffle, so two stages.',
  },
  join: {
    label: 'join, groupBy, write',
    stages: [
      { ops: 'scan orders', tasks: SCAN_TASKS },
      { ops: 'scan customers', tasks: 160 },
      { ops: 'sort-merge join, partial count', tasks: SHUFFLE_TASKS },
      { ops: 'add up the counts, write', tasks: SHUFFLE_TASKS },
    ],
    note: 'The join shuffles both tables and the groupBy shuffles again: three shuffles, four stages.',
  },
}

// Learn step 4: attempts of one task.

export const MAX_FAILURES = 4
export interface RetryState {
  failures: number
  over: 'ok' | 'aborted' | null
}
export const retryMachine: Machine<RetryState, 'fail' | 'succeed'> = {
  initial: { failures: 0, over: null },
  intro: '199 of 200 tasks are done. Task 37 runs its first attempt. Decide how it ends.',
  step(s, e) {
    if (s.over) return null
    if (e === 'succeed')
      return {
        state: { ...s, over: 'ok' },
        note:
          s.failures === 0
            ? 'All 200 tasks succeeded, so the stage is complete.'
            : `The stage is complete: every task has one attempt that succeeded. "${s.failures} failed" counts attempts, not missing data.`,
      }
    const failures = s.failures + 1
    return failures === MAX_FAILURES
      ? {
          state: { failures, over: 'aborted' },
          note: `Task 37 failed ${MAX_FAILURES} times, the limit in spark.task.maxFailures. Spark aborts the stage and the job. Read the error of its last attempt.`,
        }
      : {
          state: { ...s, failures },
          note: `The driver starts attempt ${failures + 1} of the same task. The 199 finished tasks are kept.`,
        }
  },
  next: () => null,
}

// Learn step 5: whose variable is it?

export type Counter = 'variable' | 'accumulator'
export const COUNTER_CODE: Record<Counter, string[]> = {
  variable: [
    'seen = 0',
    'def check(row):',
    '    global seen',
    '    seen += 1',
    'orders.foreach(check)',
    'print(seen)',
  ],
  accumulator: [
    'seen = sc.accumulator(0)',
    'def check(row):',
    '    seen.add(1)',
    'orders.foreach(check)',
    'print(seen.value)',
  ],
}
