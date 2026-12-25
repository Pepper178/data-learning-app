// A JDBC read in time: how Spark cuts the ranges, how many connections it opens, and what that
// does to the source. The ranges follow JDBCRelation.columnPartition in
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/datasources/jdbc/JDBCRelation.scala
// and the options https://spark.apache.org/docs/latest/sql-data-sources-jdbc.html
// (numPartitions is also the maximum number of connections). A failed task is tried again from
// the start of its range: https://spark.apache.org/docs/latest/configuration.html
// (spark.task.maxFailures, 4).
//
// The speeds are an example: one connection reads 10,000 rows a second, the database can give
// 80,000 a second in all, and its own app needs 20,000 of them. When that is too much, everybody
// gets a smaller share.
import { predictOnce } from './predict-once'

export const TOTAL = 1_000_000
const ROWS_PER_SECOND = 10_000
const DB_CAPACITY = 80_000
const APP_NEEDS = 20_000

export interface Range {
  where: string
  /** Ids in [from, to), cut to the ids that exist. */
  from: number
  to: number
}

export const number = (n: number) => n.toLocaleString('en-US')

/** The WHERE clauses Spark writes for ids 1 to `ids`, as columnPartition does it. */
export function ranges(lower: number, upper: number, wanted: number, ids: number): Range[] {
  const n = Math.min(wanted, upper - lower)
  if (n <= 1) return [{ where: 'no WHERE: the whole table', from: 1, to: ids + 1 }]
  const precise = upper / n - lower / n
  const stride = Math.trunc(precise)
  // Spark shifts the first boundary by half of what whole-number strides lose at the end.
  const shift = Math.round(((precise - stride) * n) / 2)
  const cut = (i: number) => lower + shift + i * stride
  const clip = (x: number) => Math.min(Math.max(x, 1), ids + 1)
  return Array.from({ length: n }, (_, i) => {
    const from = i === 0 ? 1 : clip(cut(i))
    const to = i === n - 1 ? ids + 1 : clip(cut(i + 1))
    const where =
      i === 0
        ? `order_id < ${cut(1)} or order_id is null`
        : i === n - 1
          ? `order_id >= ${cut(i)}`
          : `order_id >= ${cut(i)} AND order_id < ${cut(i + 1)}`
    return { where, from, to }
  })
}

export type Bounds = 'match' | 'narrow'
export type Parts = 1 | 4 | 8 | 16
export interface Query extends Range {
  rows: number
  read: number
  attempt: number
  /** Seconds after the start; null while it runs. */
  doneAt: number | null
}
export interface ReadState {
  parts: Parts
  bounds: Bounds
  stage: 'planned' | 'cut' | 'running' | 'done'
  seconds: number
  queries: readonly Query[]
}
export type ReadEvent =
  | { type: 'cut' }
  | { type: 'connect' }
  | { type: 'wait' }
  | { type: 'drop' }
  | { type: 'set'; parts: Parts; bounds: Bounds }

export const upperOf = (b: Bounds) => (b === 'match' ? TOTAL : 100_000)
export const running = (s: ReadState) =>
  s.stage === 'running' ? s.queries.filter((q) => q.doneAt === null) : []

/** Share of the wanted speed that everyone gets with this many connections open. */
export const share = (connections: number) =>
  Math.min(1, DB_CAPACITY / (connections * ROWS_PER_SECOND + APP_NEEDS))
export const appSpeed = (s: ReadState) => share(running(s).length)

/** Lets time pass until the next query is done. */
function wait(s: ReadState): ReadState {
  const open = running(s)
  const speed = ROWS_PER_SECOND * share(open.length)
  const seconds = Math.min(...open.map((q) => (q.rows - q.read) / speed))
  const at = s.seconds + seconds
  const queries = s.queries.map((q) => {
    if (q.doneAt !== null) return q
    const read = q.read + seconds * speed
    // Ranges differ by a few rows: what is almost done counts as done at the same moment.
    return q.rows - read < speed / 2 ? { ...q, read: q.rows, doneAt: at } : { ...q, read }
  })
  return {
    ...s,
    seconds: at,
    queries,
    stage: queries.every((q) => q.doneAt !== null) ? 'done' : 'running',
  }
}

export const time = (x: number) => `${Math.round(x)} s`
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : `${n} ${many}`)

function step(s: ReadState, event: ReadEvent) {
  switch (event.type) {
    case 'set':
      if (event.parts === s.parts && event.bounds === s.bounds) return null
      return {
        state: { ...start, parts: event.parts, bounds: event.bounds },
        note: 'New options, new read. Step forward to see the queries.',
      }
    case 'cut': {
      if (s.stage !== 'planned') return null
      const cuts = ranges(1, upperOf(s.bounds), s.parts, TOTAL)
      return {
        state: {
          ...s,
          stage: 'cut' as const,
          queries: cuts.map((r) => ({
            ...r,
            rows: r.to - r.from,
            read: 0,
            attempt: 1,
            doneAt: null,
          })),
        },
        note:
          cuts.length === 1
            ? 'Without a partition column there is one query for the whole table, in one task.'
            : `Spark cuts 1 to ${number(upperOf(s.bounds))} into ${s.parts} equal steps and writes one query for each. The first and the last query have an open end, so no row is left out.`,
      }
    }
    case 'connect': {
      if (s.stage !== 'cut') return null
      const n = s.queries.length
      return {
        state: { ...s, stage: 'running' as const },
        note:
          `${plural(n, 'One task opens one connection', `tasks open ${n} connections`)} to the database.` +
          (share(n) < 1
            ? ` That is more than it can serve: every query gets ${Math.round(share(n) * 100)}% of its speed, and so does the app that lives on this database.`
            : ' It can serve them all, and its own app does not notice.'),
      }
    }
    case 'wait': {
      if (s.stage !== 'running') return null
      const next = wait(s)
      const left = running(next).length
      const ended = running(s).length - left
      return {
        state: next,
        note:
          left === 0
            ? `After ${time(next.seconds)} all ${number(TOTAL)} rows are read.${s.queries.length > 1 && ended < s.queries.length ? ' The last query decided the time.' : ''}`
            : `After ${time(next.seconds)}, ${ended} of ${s.queries.length} queries are done. ${plural(left, 'One task goes on alone', 'tasks go on')}, and the other cores have nothing to do.`,
      }
    }
    case 'drop': {
      const last = running(s).at(-1)
      if (!last || last.attempt >= 4) return null
      const halfway = { ...s, seconds: s.seconds + 5 }
      const speed = ROWS_PER_SECOND * share(running(s).length) * 5
      if (running(s).some((q) => q.rows - q.read <= speed)) return null
      return {
        state: {
          ...halfway,
          queries: s.queries.map((q) =>
            q === last
              ? { ...q, read: 0, attempt: q.attempt + 1 }
              : q.doneAt === null
                ? { ...q, read: q.read + speed }
                : q,
          ),
        },
        note: 'Five seconds later the database closes the connection of the last task. Spark starts that task again, and it reads its whole range from the beginning.',
      }
    }
  }
}

const start: ReadState = {
  parts: 4,
  bounds: 'match',
  stage: 'planned',
  seconds: 0,
  queries: [],
}

const TOGETHER = 'All of them, at about the same time'
const NOT_LAST = 'All except the last one'
const NOT_FIRST = 'All except the first one'

export const MACHINE = predictOnce<ReadState, ReadEvent>(
  {
    initial: start,
    intro:
      'sales.orders has order_id 1 to 1,000,000. The cluster has 16 free cores. Choose the options, then step forward through the read.',
    step,
    next: (s): ReadEvent | null =>
      s.stage === 'planned'
        ? { type: 'cut' }
        : s.stage === 'cut'
          ? { type: 'connect' }
          : s.stage === 'running'
            ? { type: 'wait' }
            : null,
  },
  {
    place: 'read',
    ask: (s, after) => {
      if (s.stage !== 'running' || s.seconds > 0 || s.queries.length === 1) return null
      const next = after({ type: 'wait' })
      if (!next) return null
      const done = next.queries.map((q) => q.doneAt !== null)
      return {
        text: `which of the ${s.queries.length} queries finish first?`,
        options: [TOGETHER, NOT_LAST, NOT_FIRST],
        answer: done.every(Boolean) ? TOGETHER : done.at(-1) === false ? NOT_LAST : NOT_FIRST,
        why:
          s.bounds === 'match'
            ? 'The bounds fit the ids, so all ranges hold about the same number of rows.'
            : 'The bounds end at 100,000, so the open end of the last range takes over 900,000 rows.',
      }
    },
    decides: (event) => event.type === 'wait',
  },
)

export function code(s: ReadState): { lines: string[]; current: number[] } {
  const split =
    s.parts === 1
      ? []
      : [
          '  .option("partitionColumn",',
          '    "order_id")',
          '  .option("lowerBound", "1")',
          `  .option("upperBound", "${upperOf(s.bounds)}")`,
          `  .option("numPartitions", "${s.parts}")`,
        ]
  return {
    lines: [
      '(spark.read.format("jdbc")',
      '  .option("url", jdbc_url)',
      '  .option("dbtable",',
      '    "sales.orders")',
      ...split,
      '  .load()',
      '  .write.mode("overwrite")',
      '  .saveAsTable("bronze.orders"))',
    ],
    current: split.map((_, i) => 4 + i),
  }
}
