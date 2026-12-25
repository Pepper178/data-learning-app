// One query through Catalyst's phases, then the scan it produced: which folders are listed
// and which row groups the Parquet reader skips by their min and max. Plans, PushedFilters
// and the number of rows each scan returned were printed by Spark 4.3.0 for these files:
// three days of `orders`, one file a day, three row groups of 200 rows. See also
// https://spark.apache.org/docs/latest/sql-data-sources-parquet.html and
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/datasources/parquet/ParquetFilters.scala
//
// Simplified on purpose: expression ids, casts and ColumnarToRow are left out of the plans, and
// a reader can also skip by dictionary, bloom filter and page index.
import type { Machine } from '../kit/sim'

export type Filter = 'partition' | 'column' | 'upper' | 'udf'
export type Layout = 'mixed' | 'sorted'
export interface CatalystConfig {
  filter: Filter
  layout: Layout
}

export const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03'] as const
export const GROUP_ROWS = 200
const COLUMNS = ['order_id', 'customer_id', 'country', 'total'] as const

export interface RowGroup {
  min: string
  max: string
  /** Rows per country. */
  counts: Partial<Record<string, number>>
}
const ALL = { DE: 50, JP: 50, US: 50, VN: 50 }
/** The row groups of each day's file. */
export const FILES: Record<Layout, readonly RowGroup[]> = {
  mixed: [0, 1, 2].map(() => ({ min: 'DE', max: 'VN', counts: ALL })),
  sorted: [
    { min: 'DE', max: 'DE', counts: { DE: 200 } },
    { min: 'JP', max: 'US', counts: { JP: 100, US: 100 } },
    { min: 'US', max: 'VN', counts: { US: 50, VN: 150 } },
  ],
}
export const COUNTRIES = ['DE', 'JP', 'US', 'VN'] as const

export const mayHold = (g: RowGroup, value: string) => g.min <= value && value <= g.max

export const FILTER_CODE: Record<Filter, string> = {
  partition: 'order_date == "2026-12-01"',
  column: 'country == "VN"',
  upper: 'upper(country) == "VN"',
  udf: 'is_vn(country)',
}
const CONDITION: Record<Filter, string> = {
  partition: 'order_date = 2026-12-01',
  column: 'country = VN',
  upper: 'upper(country) = VN',
  udf: 'is_vn(country)',
}

/** What the scan node of the physical plan asks the files for. */
export function scanNode(filter: Filter) {
  return {
    partitionFilters: filter === 'partition' ? 'order_date = 2026-12-01' : 'none',
    pushedFilters:
      filter === 'column'
        ? 'IsNotNull(country), EqualTo(country,VN)'
        : filter === 'upper'
          ? 'IsNotNull(country)'
          : 'none',
    readSchema: COLUMNS.filter(
      (c) => c === 'order_id' || c === 'total' || (c === 'country' && filter !== 'partition'),
    ),
  }
}

export type GroupFate = 'read' | 'skipped' | 'not opened'
export function fate(c: CatalystConfig, day: string, g: RowGroup): GroupFate {
  if (c.filter === 'partition') return day === DAYS[0] ? 'read' : 'not opened'
  return c.filter === 'column' && !mayHold(g, 'VN') ? 'skipped' : 'read'
}

export interface ScanResult {
  groups: number
  files: number
  rowsRead: number
  rowsOut: number
}
export function scan(c: CatalystConfig): ScanResult {
  const all = DAYS.flatMap((day) => FILES[c.layout].map((g) => ({ g, fate: fate(c, day, g) })))
  const read = all.filter((x) => x.fate === 'read')
  return {
    groups: read.length,
    files: c.filter === 'partition' ? 1 : DAYS.length,
    rowsRead: read.length * GROUP_ROWS,
    rowsOut:
      c.filter === 'partition'
        ? read.length * GROUP_ROWS
        : read.reduce((n, x) => n + (x.g.counts.VN ?? 0), 0),
  }
}
export const GROUPS = DAYS.length * 3

export const PHASES = ['parsed', 'analyzed', 'optimized', 'physical', 'scanned'] as const
export type Phase = (typeof PHASES)[number]
export const PHASE_NAME: Record<Phase, string> = {
  parsed: 'Parsed logical plan',
  analyzed: 'Analyzed logical plan',
  optimized: 'Optimized logical plan',
  physical: 'Physical plan',
  scanned: 'Physical plan',
}

export interface PlanNode {
  id: string
  text: string
}

/** The plan from the result down to the files, as explain(True) prints it. */
export function planNodes(filter: Filter, phase: Phase): PlanNode[] {
  const project = { id: 'project', text: 'Project order_id, total' }
  const inner = { id: 'inner', text: 'Project order_id, country, total, order_date' }
  const node = { id: 'filter', text: `Filter ${CONDITION[filter]}` }
  if (phase === 'parsed')
    return [
      { id: 'project', text: "Project 'order_id, 'total" },
      node,
      { id: 'inner', text: "Project 'order_id, 'country, 'total, 'order_date" },
      { id: 'relation', text: 'orders' },
    ]
  const relation = { id: 'relation', text: 'Relation orders, 5 columns, parquet' }
  if (phase === 'analyzed') return [project, node, inner, relation]
  const strict =
    filter === 'udf' ? '' : `${filter === 'partition' ? 'order_date' : 'country'} is not null and `
  const optimized = { id: 'filter', text: `Filter ${strict}${CONDITION[filter]}` }
  const python = { id: 'python', text: 'ArrowEvalPython is_vn(country)' }
  if (phase === 'optimized')
    return [project, optimized, ...(filter === 'udf' ? [python] : []), relation]
  return [
    project,
    ...(filter === 'partition' ? [] : [optimized]),
    ...(filter === 'udf' ? [python] : []),
    { id: 'relation', text: 'FileScan parquet orders' },
  ]
}

export interface CatalystState {
  phase: Phase
  prediction?: string | null
}
export type CatalystEvent = { type: 'go' } | { type: 'predict'; value: string | null }

function noteFor(c: CatalystConfig, phase: Phase): string {
  const s = scan(c)
  switch (phase) {
    case 'parsed':
      return ''
    case 'analyzed':
      return 'Analysis: Spark looks up the table and finds the type of every column. A misspelled column name would fail here, before any data is read.'
    case 'optimized':
      return c.filter === 'udf'
        ? 'Optimization: unused columns go, but Catalyst cannot look inside is_vn. It adds a node that sends rows to a Python worker, and the filter must wait above it.'
        : 'Optimization: the filter moves below the select, next to the table, and the inner select is no longer needed. The result is the same with less work.'
    case 'physical':
      return c.filter === 'partition'
        ? 'Physical planning: order_date is a folder name, so the filter becomes a PartitionFilter. No Filter node is left.'
        : c.filter === 'column'
          ? 'Physical planning: the comparison is also handed to the Parquet reader, as PushedFilters. The Filter node stays, because a row group is kept or skipped as a whole.'
          : c.filter === 'upper'
            ? 'Physical planning: Parquet knows the min and max of country, not of upper(country). Only IsNotNull is pushed down, which skips nothing here.'
            : 'Physical planning: nothing can be pushed down. The scan node has no filters at all.'
    case 'scanned':
      return `The scan opens ${s.files} of ${DAYS.length} files and reads ${s.groups} of ${GROUPS} row groups: ${s.rowsRead.toLocaleString('en-US')} rows, of which ${s.rowsOut} are in the result.`
  }
}

const OPTIONS = [`3 of ${GROUPS}`, `6 of ${GROUPS}`, `${GROUPS} of ${GROUPS}`]

export function catalystMachine(
  c: CatalystConfig,
  last: Phase = 'scanned',
): Machine<CatalystState, CatalystEvent> {
  const after = (p: Phase) => (p === last ? null : (PHASES[PHASES.indexOf(p) + 1] ?? null))
  const asks = (s: CatalystState) => s.phase === 'physical' && last === 'scanned'
  return {
    initial: { phase: 'parsed' },
    intro:
      'Your code is only a tree of steps so far, in the order you wrote them. Press Forward: each phase of Catalyst rewrites the tree.',
    step(s, e) {
      if (e.type === 'predict')
        return asks(s) && s.prediction === undefined
          ? {
              state: { ...s, prediction: e.value },
              note: 'Step forward: an action runs the plan, and the executors open the files.',
            }
          : null
      const phase = after(s.phase)
      return phase ? { state: { ...s, phase }, note: noteFor(c, phase) } : null
    },
    next: (s) =>
      after(s.phase) === null || (asks(s) && s.prediction === undefined) ? null : { type: 'go' },
  }
}

export function prediction(c: CatalystConfig) {
  const s = scan(c)
  return {
    question: 'how many row groups will the scan read?',
    options: OPTIONS,
    answer: `${s.groups} of ${GROUPS}`,
    why:
      c.filter === 'partition'
        ? 'Two of the three folders were never opened. Look for PartitionFilters in the plan.'
        : s.groups < GROUPS
          ? 'In a sorted file only the last row group can hold VN. The min and max in the footer rule out the others.'
          : c.filter === 'column'
            ? 'The filter was pushed, but every row group runs from DE to VN, so none can be ruled out. Sort the files by country when you write them.'
            : 'Without a usable pushed filter, min and max are never compared. Compare PushedFilters in the plan with the rows the scan returned in the SQL tab.',
  }
}

export function code(filter: Filter): string[] {
  const wrapped: Record<Filter, string[]> = {
    partition: ['  .filter(F.col("order_date")', '    == "2026-12-01")'],
    column: ['  .filter(F.col("country")', '    == "VN")'],
    upper: ['  .filter(F.upper("country")', '    == "VN")'],
    udf: ['  .filter(is_vn("country"))'],
  }
  return [
    '(spark.read.parquet("orders")',
    '  .select("order_id", "country",',
    '    "total", "order_date")',
    ...wrapped[filter],
    '  .select("order_id", "total")',
    '  .collect())',
  ]
}

// Learn step 2: one explain() output, read with three questions.

export type Question = 'read' | 'shuffles' | 'fused'
export const EXPLAIN = [
  '* HashAggregate (5)',
  '+- Exchange (4)',
  '   +- * HashAggregate (3)',
  '      +- * Filter (2)',
  '         +- Scan parquet (1)',
  '',
  '(1) Scan parquet',
  'PushedFilters: [IsNotNull(country)',
  '  , EqualTo(country,VN)]',
  'ReadSchema: struct<country:string>',
] as const
export const ANSWERS: Record<Question, { lines: number[]; text: string }> = {
  read: {
    lines: [7, 8, 9],
    text: 'There is no PartitionFilters line, so the scan opens every folder. It asks for one column and hands country = VN to the Parquet reader.',
  },
  shuffles: {
    lines: [1],
    text: 'One Exchange means one shuffle, so the query has two stages: nodes 1 to 3 run below it and node 5 above it.',
  },
  fused: {
    lines: [0, 2, 3],
    text: 'A * marks operators compiled into one function by whole-stage codegen. Filter and the first HashAggregate handle a row without a call between them.',
  },
}

// Learn step 4: what each way of writing the filter leaves for the reader.

export type Blocker = 'plain' | 'cast' | 'upper' | 'udf' | 'cache'
export const BLOCKERS: Record<
  Blocker,
  { label: string; code: string[]; pushed: string; works: boolean; fix: string }
> = {
  plain: {
    label: 'Raw column',
    code: ['orders.filter(', '  F.col("customer_id") == 42)'],
    pushed: 'IsNotNull(customer_id), EqualTo(customer_id,42)',
    works: true,
    fix: 'A column compared with a value of its own type: the reader can check it against min and max.',
  },
  cast: {
    label: 'Cast',
    code: ['orders.filter(', '  F.col("customer_id")', '   .cast("string") == "42")'],
    pushed: 'IsNotNull(customer_id)',
    works: false,
    fix: 'The files store numbers, the filter compares text. Compare with the number 42 instead.',
  },
  upper: {
    label: 'Function',
    code: ['orders.filter(', '  F.lower("status") == "paid")'],
    pushed: 'IsNotNull(status)',
    works: false,
    fix: 'The files hold no min and max of lower(status). Store a clean column and filter on that.',
  },
  udf: {
    label: 'Python UDF',
    code: ['orders.filter(', '  is_paid(F.col("status")))'],
    pushed: 'none',
    works: false,
    fix: 'Catalyst cannot see what the function does. Use F.col("status") == "paid".',
  },
  cache: {
    label: 'After cache()',
    code: ['orders.cache().filter(', '  F.col("status") == "paid")'],
    pushed: 'none for this filter',
    works: false,
    fix: 'The cache stores all of orders first, so the files were read without the filter. Filter first, then cache.',
  },
}

// Learn step 5: the way of one batch through a Python worker.

export type UdfPlace = 'jvm' | 'sent' | 'tagged' | 'back'
export type UdfEvent = 'send' | 'run' | 'return'
export const EMAILS = ['an@shop.vn', 'bo@mail.com', 'chi@shop.vn', 'dee@post.de'] as const
/** What the learner's function returns. */
export const domainOf = (email: string) => email.split('@')[1] ?? ''
const UDF_STEPS: Record<UdfEvent, { from: UdfPlace; to: UdfPlace; note: string }> = {
  send: {
    from: 'jvm',
    to: 'sent',
    note: 'The executor writes the email column as an Arrow batch and sends it to another process. The task waits.',
  },
  run: {
    from: 'sent',
    to: 'tagged',
    note: 'Python calls your function once for every row of the batch. Spark sees neither the code nor its cost.',
  },
  return: {
    from: 'tagged',
    to: 'back',
    note: 'The answers travel back and are joined to the rows. F.regexp_extract("email", "@(.+)", 1) gives the same answers without leaving the executor.',
  },
}
export const udfMachine: Machine<UdfPlace, UdfEvent> = {
  initial: 'jvm',
  intro:
    'Four rows wait in the executor, a Java process. To run a Python function on them, they have to leave it.',
  step: (s, e) =>
    UDF_STEPS[e].from === s ? { state: UDF_STEPS[e].to, note: UDF_STEPS[e].note } : null,
  next: () => null,
}
