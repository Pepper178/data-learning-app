// PySpark in small examples. Every result shown here was produced with Spark 4.3.0 and Python
// 3.10 (pandas 2.3, PyArrow 25) on 2026-12-30: read modes, NULL logic, frames, explode and
// assertDataFrameEqual. Batch size: spark.sql.execution.arrow.maxRecordsPerBatch = 10000.
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

// ---------- 09: read, select, filter ----------

export type ReadMode = 'PERMISSIVE' | 'DROPMALFORMED' | 'FAILFAST'
export const READ_MODES: readonly ReadMode[] = ['PERMISSIVE', 'DROPMALFORMED', 'FAILFAST']
export function readMode(mode: ReadMode): Case {
  const good = row([1, '20.50'])
  const last = row([3, '35.00'])
  const cols = ['order_id', 'amount']
  return {
    code: [
      '# file: 1,20.50 | 2,n/a | 3,35.00',
      'spark.read.csv(path, schema=schema,',
      `    mode="${mode}")`,
    ],
    tables: [
      table(
        'What you get',
        cols,
        mode === 'PERMISSIVE'
          ? [good, row([2, 'NULL'], 'new', 'changed'), last]
          : mode === 'DROPMALFORMED'
            ? [good, last]
            : [],
        'nothing: the job stops at row 2',
      ),
    ],
    note: {
      PERMISSIVE: 'The row stays, and n/a becomes NULL. Nothing tells you about it.',
      DROPMALFORMED: 'The whole row 2 is gone. Nothing tells you about it.',
      FAILFAST: 'The first bad row stops the job, so nobody can miss it.',
    }[mode],
  }
}

export type Op = 'filter' | 'tax' | 'drop'
export interface StepsState {
  ops: readonly Op[]
  /** Jobs that Spark has run. */
  jobs: number
  /** The result on the screen belongs to the current query. */
  shown: boolean
  failed: boolean
}
export type StepsEvent = { type: Op } | { type: 'show' }
const OP_CODE: Record<Op, string> = {
  filter: '  .filter(F.col("status") == "paid")',
  tax: '  .withColumn("tax", amount * 0.1)',
  drop: '  .drop("amount")',
}
export const stepsCode = (s: StepsState): string[] => [
  'q = (orders',
  ...s.ops.map((o) => OP_CODE[o]),
  '  )',
  ...(s.shown ? ['q.show()'] : []),
]
const ORDERS = [
  { id: 1, status: 'paid', amount: 20 },
  { id: 2, status: 'open', amount: 50 },
  { id: 3, status: 'paid', amount: 30 },
]
export function stepsTable(s: StepsState): TableData {
  const has = (o: Op) => s.ops.includes(o)
  const cols = [
    'order_id',
    'status',
    ...(has('drop') ? [] : ['amount']),
    ...(has('tax') ? ['tax'] : []),
  ]
  const rows = ORDERS.filter((o) => !has('filter') || o.status === 'paid').map((o) =>
    row([
      o.id,
      o.status,
      ...(has('drop') ? [] : [o.amount]),
      ...(has('tax') ? [(o.amount * 0.1).toFixed(1)] : []),
    ]),
  )
  return table(s.shown ? 'Result of show()' : 'What q would give', cols, rows)
}
export const STEPS: Machine<StepsState, StepsEvent> = {
  initial: { ops: [], jobs: 0, shown: false, failed: false },
  intro: 'q is the table orders, without any step. Spark has read nothing. Add a step.',
  step(s, e) {
    if (e.type === 'show') {
      if (s.shown || s.jobs >= 3) return null
      return {
        state: { ...s, jobs: s.jobs + 1, shown: true, failed: false },
        note: `show() is an action. Spark plans all ${s.ops.length} steps together, reads the data and returns rows.`,
      }
    }
    if (s.ops.includes(e.type)) return null
    if (e.type === 'tax' && s.ops.includes('drop'))
      return {
        state: { ...s, failed: true },
        note: 'UNRESOLVED_COLUMN: amount is not in q any more. The error comes at once, because names are checked while the query is built.',
      }
    return {
      state: { ...s, ops: [...s.ops, e.type], shown: false, failed: false },
      note: {
        filter:
          'Two of the three rows would stay. Nothing has run: filter only adds a step to the plan.',
        tax: 'q would have one more column. orders itself is unchanged.',
        drop: 'The column amount is gone from q. Later steps cannot use it.',
      }[e.type],
    }
  },
  next(s) {
    if (!s.ops.includes('filter')) return { type: 'filter' }
    if (!s.ops.includes('tax') && !s.ops.includes('drop')) return { type: 'tax' }
    return s.shown || s.jobs >= 3 ? null : { type: 'show' }
  },
}

// ---------- 10: NULL ----------

export type Truth = true | false | null
export const say = (t: Truth) => (t === null ? 'NULL' : String(t))
type Status = 'paid' | 'open' | null
export type Condition = 'ne' | 'eq' | 'isnull' | 'nullsafe' | 'notin'
export const CONDITIONS: Record<Condition, { code: string; test: (s: Status) => Truth }> = {
  ne: { code: 'status != "paid"', test: (s) => (s === null ? null : s !== 'paid') },
  eq: { code: 'status == "paid"', test: (s) => (s === null ? null : s === 'paid') },
  isnull: { code: 'status.isNull()', test: (s) => s === null },
  nullsafe: { code: '~status.eqNullSafe("paid")', test: (s) => s !== 'paid' },
  notin: {
    code: '~status.isin("paid", None)',
    // x = NULL is unknown, so the list test is true for paid and unknown for all others.
    test: (s) => (s === 'paid' ? false : null),
  },
}
export const CONDITION_IDS = Object.keys(CONDITIONS) as Condition[]
export type StatusPick = 'paid' | 'open' | 'null'
export function nullLogic(pick: StatusPick): Case {
  const status = pick === 'null' ? null : pick
  return {
    code: [`# one row: status = ${status ?? 'NULL'}`, 'orders.filter(condition)'],
    tables: [
      table(
        'The condition for this row',
        ['Condition', 'Answer', 'Row'],
        (['eq', 'ne', 'isnull', 'nullsafe'] as const).map((c) => {
          const t = CONDITIONS[c].test(status)
          return row(
            [CONDITIONS[c].code, say(t), t === true ? 'stays' : 'dropped'],
            t === true ? 'active' : undefined,
          )
        }),
      ),
    ],
    note:
      status === null
        ? 'Both == and != answer NULL. The row is dropped in both cases, as if it did not exist.'
        : 'With a real value every condition answers true or false.',
  }
}

export const FILTER_ROWS: readonly { id: number; status: Status }[] = [
  { id: 1, status: 'paid' },
  { id: 2, status: 'open' },
  { id: 3, status: null },
  { id: 4, status: 'paid' },
]
export const kept = (c: Condition) =>
  FILTER_ROWS.filter((r) => CONDITIONS[c].test(r.status) === true).length
export interface FilterState {
  done: number
}
export type FilterEvent = { type: 'row' }
const filterMachine = (c: Condition) =>
  predictOnce<FilterState, FilterEvent>(
    {
      initial: { done: 0 },
      intro: 'Four orders wait in front of the filter. Order 3 has no status.',
      step(s) {
        const r = FILTER_ROWS[s.done]
        if (!r) return null
        const t = CONDITIONS[c].test(r.status)
        const end = s.done === 3 ? ` In all, ${kept(c)} of 4 rows stay.` : ''
        return {
          state: { done: s.done + 1 },
          note: `Order ${r.id}, status ${r.status ?? 'NULL'}: the answer is ${say(t)}. ${
            t === true ? 'The row stays.' : 'Only true lets a row pass, so it is dropped.'
          }${end}`,
        }
      },
      next: (s) => (s.done < 4 ? { type: 'row' } : null),
    },
    {
      ask: (s) =>
        s.done === 0
          ? {
              text: `How many of the four rows stay with ${CONDITIONS[c].code}?`,
              options: ['0', '1', '2', '3'],
              answer: String(kept(c)),
              why: {
                ne: 'Only order 2. For order 3 the answer is NULL, not true.',
                eq: 'The two paid orders.',
                isnull: 'Only order 3.',
                nullsafe: 'Orders 2 and 3: eqNullSafe never answers NULL.',
                notin: 'None. With a NULL in the list, NOT IN is never true.',
              }[c],
            }
          : null,
      decides: (_, s) => s.done === 3,
    },
  )
export const FILTERS = Object.fromEntries(
  CONDITION_IDS.map((c) => [c, filterMachine(c)]),
) as Record<Condition, ReturnType<typeof filterMachine>>

export type Amount = '150' | '50' | '5' | 'null'
export function whenOrder(pick: Amount): Case {
  const n = pick === 'null' ? null : Number(pick)
  const chain = (limits: readonly [number, string][]) =>
    limits.find(([limit]) => n !== null && n >= limit)?.[1] ?? 'small'
  const right = chain([
    [100, 'big'],
    [20, 'medium'],
  ])
  const wrong = chain([
    [20, 'medium'],
    [100, 'big'],
  ])
  return {
    code: [
      'A: when(>= 100, "big")',
      '   .when(>= 20, "medium")',
      'B: when(>= 20, "medium")',
      '   .when(>= 100, "big")',
      'both: .otherwise("small")',
    ],
    tables: [
      table(
        `amount = ${n ?? 'NULL'}`,
        ['Order of the tests', 'Result'],
        [
          row(['A: large first', right], 'active'),
          row(
            ['B: small first', wrong],
            wrong === right ? 'active' : 'failed',
            wrong === right ? undefined : 'wrong',
          ),
        ],
      ),
    ],
    note:
      n === null
        ? 'No comparison with NULL is true, so both chains end in otherwise. A missing amount now looks like a small one.'
        : wrong === right
          ? 'Here both orders give the same result.'
          : '150 is also >= 20. In B this test comes first and wins, so B never returns big.',
  }
}

export type Zone = 'UTC' | 'Asia/Ho_Chi_Minh' | 'America/New_York'
const LOCAL: Record<Zone, [string, string]> = {
  UTC: ['2026-03-01 23:30', '2026-03-01'],
  'Asia/Ho_Chi_Minh': ['2026-03-02 06:30', '2026-03-02'],
  'America/New_York': ['2026-03-01 18:30', '2026-03-01'],
}
export function dayZone(zone: Zone): Case {
  const [ts, day] = LOCAL[zone]
  return {
    code: ['spark.conf.set(', '  "spark.sql.session.timeZone",', `  "${zone}")`],
    tables: [
      table('One order, paid at 23:30 UTC', ['ts', 'to_date("ts")'], [row([ts, day], 'active')]),
    ],
    note:
      zone === 'Asia/Ho_Chi_Minh'
        ? 'The same moment, but already the next morning. The order counts for 2 March.'
        : 'In this zone it is still 1 March, so the order counts for that day.',
  }
}

// ---------- 11: windows ----------

export type Rank = 'row_number' | 'rank' | 'dense_rank'
const RANKS: Record<Rank, [number, number, number]> = {
  row_number: [1, 2, 3],
  rank: [1, 1, 3],
  dense_rank: [1, 1, 2],
}
export function rankTies(fn: Rank): Case {
  const r = RANKS[fn]
  return {
    code: [
      'w = (Window.partitionBy("shop")',
      '     .orderBy(F.desc("amount")))',
      `F.${fn}().over(w)`,
    ],
    tables: [
      table(
        'Shop north',
        ['order', 'amount', fn],
        [row(['a', 30, r[0]]), row(['b', 30, r[1]]), row(['c', 10, r[2]])].map((x, i) =>
          r[i] === 1 ? { ...x, state: 'active' as const } : x,
        ),
      ),
    ],
    note: {
      row_number: 'One winner only. a and b are equal, so chance decides which of them is first.',
      rank: 'a and b share place 1, and place 2 is left out. A filter on 1 keeps both.',
      dense_rank: 'a and b share place 1, and no number is left out.',
    }[fn],
  }
}

export const SALES = [
  { day: 1, amount: 10 },
  { day: 2, amount: 30 },
  { day: 2, amount: 30 },
  { day: 4, amount: 5 },
] as const
export type Frame = 'default' | 'rows' | 'last2' | 'all'
export const FRAMES: Record<
  Frame,
  { label: string; code: readonly string[]; holds: (at: number, i: number) => boolean }
> = {
  default: {
    label: 'default',
    code: ['# no frame given: a range frame'],
    holds: (at, i) => (SALES[i]?.day ?? 0) <= (SALES[at]?.day ?? 0),
  },
  rows: {
    label: 'rows up to here',
    code: ['  .rowsBetween(', '    Window.unboundedPreceding, 0)'],
    holds: (at, i) => i <= at,
  },
  last2: {
    label: 'last 2 rows',
    code: ['  .rowsBetween(-1, 0)'],
    holds: (at, i) => i === at || i === at - 1,
  },
  all: {
    label: 'whole group',
    code: ['  .rowsBetween(', '    Window.unboundedPreceding,', '    Window.unboundedFollowing)'],
    holds: () => true,
  },
}
export const FRAME_IDS = Object.keys(FRAMES) as Frame[]
export const inFrame = (f: Frame, at: number) =>
  SALES.map((_, i) => i).filter((i) => FRAMES[f].holds(at, i))
export const frameSum = (f: Frame, at: number) =>
  inFrame(f, at).reduce((sum, i) => sum + (SALES[i]?.amount ?? 0), 0)
export interface WindowState {
  /** The current row; -1 before the start. */
  at: number
}
export type WindowEvent = { type: 'row' }
export const windowMachine = (f: Frame): Machine<WindowState, WindowEvent> => ({
  initial: { at: -1 },
  intro: 'Four sales of one shop, sorted by day. Go to the first row.',
  step(s) {
    const at = s.at + 1
    if (at >= SALES.length) return null
    const parts = inFrame(f, at).map((i) => SALES[i]?.amount)
    return {
      state: { at },
      note: `Row ${at + 1}: ${parts.join(' + ')} = ${frameSum(f, at)}.${
        f === 'default' && at === 1
          ? ' The next row has the same day, so the default frame already includes it.'
          : f === 'default' && at === 2
            ? ' It has the same day as row 2, so both show the same total.'
            : ''
      }`,
    }
  },
  next: (s) => (s.at < SALES.length - 1 ? { type: 'row' } : null),
})
export const WINDOWS = Object.fromEntries(FRAME_IDS.map((f) => [f, windowMachine(f)])) as Record<
  Frame,
  Machine<WindowState, WindowEvent>
>

// ---------- 12: nested data ----------

export type Explode = 'explode' | 'explode_outer' | 'posexplode'
export function explodeRows(fn: Explode): Case {
  const pos = fn === 'posexplode'
  const r = (id: number, p: number, sku: string) => row(pos ? [id, p, sku] : [id, sku])
  return {
    code: ['# order 1: [a, b]   order 2: []', `orders.select("id", F.${fn}("skus"))`],
    tables: [
      table('Result', pos ? ['id', 'pos', 'col'] : ['id', 'col'], [
        r(1, 0, 'a'),
        r(1, 1, 'b'),
        ...(fn === 'explode_outer' ? [row([2, 'NULL'], 'active', 'kept')] : []),
      ]),
    ],
    note: {
      explode: 'Order 1 has two rows now. Order 2 has an empty array, so it is gone.',
      explode_outer: 'Order 2 stays with a NULL, so a count of orders is still right.',
      posexplode: 'You also get the position. Order 2 is gone, as with explode.',
    }[fn],
  }
}

interface Event {
  id: string
  total: number
  items: readonly (readonly [string, number])[]
}
export const EVENTS: readonly Event[] = [
  {
    id: 'A',
    total: 50,
    items: [
      ['a', 2],
      ['b', 1],
    ],
  },
  { id: 'B', total: 20, items: [['c', 1]] },
  { id: 'C', total: 10, items: [] },
]
export type Flatten = 'explode' | 'explode_outer' | 'aggregate'
export const FLATTENS: readonly Flatten[] = ['explode', 'explode_outer', 'aggregate']
export interface JsonState {
  stage: 0 | 1 | 2 | 3
}
export type JsonEvent = { type: 'go' }
interface FlatRow {
  id: string
  total: number
  sku: string
  qty: number | null
}
export function flatRows(how: Flatten): FlatRow[] {
  return EVENTS.flatMap(({ id, total, items }): FlatRow[] => {
    if (how === 'aggregate')
      return [{ id, total, sku: '', qty: items.reduce((sum, [, q]) => sum + q, 0) }]
    if (items.length === 0)
      return how === 'explode_outer' ? [{ id, total, sku: 'NULL', qty: null }] : []
    return items.map(([sku, qty]) => ({ id, total, sku, qty }))
  })
}
export const revenue = (how: Flatten) => flatRows(how).reduce((sum, r) => sum + r.total, 0)
export const orderCount = (how: Flatten) => new Set(flatRows(how).map((r) => r.id)).size
export const TRUE_REVENUE = EVENTS.reduce((sum, e) => sum + e.total, 0)
export const jsonMachine = (how: Flatten): Machine<JsonState, JsonEvent> => ({
  initial: { stage: 0 },
  intro: 'Three orders as JSON texts. Order C has no items. The true revenue is 80.',
  step(s) {
    if (s.stage === 3) return null
    const stage = (s.stage + 1) as 1 | 2 | 3
    return {
      state: { stage },
      note: [
        '',
        'from_json made columns. items is one array per row, so there are still three rows.',
        {
          explode: 'One row for each item. The total 50 stands in two rows, and order C is gone.',
          explode_outer:
            'One row for each item, and order C stays with NULLs. The total 50 stands in two rows.',
          aggregate: 'The units were added inside the array. There are still three rows.',
        }[how],
        {
          explode:
            'The sum is 120 in place of 80, and one order is missing. Both numbers are wrong.',
          explode_outer:
            'All three orders are there, but the sum is 130 in place of 80: the total of A counts twice.',
          aggregate:
            'The sum is 80 and the count is 3. Both are right, without a shuffle for the units.',
        }[how],
      ][stage] as string,
    }
  },
  next: (s) => (s.stage < 3 ? { type: 'go' } : null),
})
export const JSONS = {
  explode: jsonMachine('explode'),
  explode_outer: jsonMachine('explode_outer'),
  aggregate: jsonMachine('aggregate'),
} satisfies Record<Flatten, unknown>
export function jsonTable(how: Flatten, stage: number): TableData {
  if (stage === 0)
    return table(
      'raw',
      ['raw'],
      EVENTS.map((e) =>
        row([
          `{"id":"${e.id}","total":${e.total},"items":[${e.items.map(([s]) => `{"sku":"${s}",…}`).join(',')}]}`,
        ]),
      ),
    )
  if (stage === 1)
    return table(
      'parsed',
      ['id', 'total', 'items'],
      EVENTS.map((e) =>
        row([e.id, e.total, `[${e.items.map(([s, q]) => `{${s}, ${q}}`).join(', ')}]`]),
      ),
    )
  const rows = flatRows(how)
  return how === 'aggregate'
    ? table(
        'one row per order',
        ['id', 'total', 'units'],
        rows.map((r) => row([r.id, r.total, r.qty ?? 0])),
      )
    : table(
        'one row per item',
        ['id', 'total', 'sku', 'qty'],
        rows.map((r, i) => {
          const again = rows.findIndex((x) => x.id === r.id) < i
          return row(
            [r.id, r.total, r.sku, r.qty ?? 'NULL'],
            again ? 'failed' : undefined,
            again ? 'total again' : undefined,
          )
        }),
      )
}
export const jsonCode = (how: Flatten): string[] => [
  'raw.select(F.from_json("raw", schema)',
  '           .alias("j")).select("j.*")',
  how === 'aggregate' ? 'F.aggregate("items", F.lit(0), add_qty)' : `F.${how}("items")`,
  'F.sum("total"), F.count_distinct("id")',
]

// ---------- 13: Python functions ----------

export type Way = 'builtin' | 'udf' | 'pandas'
export const PARTITION_ROWS = 25_000
export const BATCH = 10_000
export const calls = (way: Way) =>
  way === 'builtin' ? 0 : way === 'udf' ? PARTITION_ROWS : Math.ceil(PARTITION_ROWS / BATCH)
export function pythonBatches(way: Way): Case {
  return {
    code: {
      builtin: ['F.upper("name")'],
      udf: ['@F.udf("string")', 'def up(name):         # one value', '    return name.upper()'],
      pandas: [
        '@F.pandas_udf("string")',
        'def up(names):        # a Series',
        '    return names.str.upper()',
      ],
    }[way],
    tables: [
      table(
        'One partition with 25,000 rows',
        ['Where it runs', 'Calls of your function'],
        [
          row(
            [way === 'builtin' ? 'JVM' : 'Python process', calls(way).toLocaleString('en-US')],
            way === 'builtin' ? 'active' : undefined,
          ),
        ],
      ),
    ],
    note: {
      builtin: 'The data stays in the JVM, and no Python runs on the executor.',
      udf: 'The data travels to Python in batches, but your function is called for every row.',
      pandas: 'Three batches: 10,000, 10,000 and 5,000 rows. Each call works on a whole batch.',
    }[way],
  }
}

export type Tool = 'builtin' | 'udf' | 'pandas' | 'map' | 'apply'
export const TOOL_LABEL: Record<Tool, string> = {
  builtin: 'Built-in function',
  udf: 'udf',
  pandas: 'pandas_udf',
  map: 'mapInPandas',
  apply: 'applyInPandas',
}
export const TOOLS = Object.keys(TOOL_LABEL) as Tool[]
export type Verdict = 'best' | 'works' | 'no'
export interface Job {
  title: string
  best: Tool
  answers: Record<Tool, readonly [Verdict, string]>
}
export const JOBS: readonly Job[] = [
  {
    title: 'Lower-case the domain of an email address',
    best: 'builtin',
    answers: {
      builtin: ['best', 'split_part and lower do it in the JVM. Nothing travels to Python.'],
      udf: [
        'works',
        'Right result, but every row goes to Python and back for a simple text change.',
      ],
      pandas: ['works', 'Right result, but all rows still travel to Python and back.'],
      map: ['works', 'Right result, but the whole rows go to Python for one small column.'],
      apply: ['works', 'Right result, but it shuffles the table into groups for nothing.'],
    },
  },
  {
    title: 'Check phone numbers with a library, one number per call',
    best: 'udf',
    answers: {
      builtin: ['no', 'Spark has no function that knows the number rules of each country.'],
      udf: [
        'best',
        'The library takes one number per call, and so does a udf. The simplest form wins.',
      ],
      pandas: ['works', 'Right result, but you write a loop over the batch and gain little.'],
      map: ['works', 'Right result, with more code: you handle all columns of the row yourself.'],
      apply: ['works', 'Right result, but it shuffles the table into groups for nothing.'],
    },
  },
  {
    title: 'Score rows with a model that takes 20 seconds to load',
    best: 'map',
    answers: {
      builtin: ['no', 'Spark cannot run your own model file with a built-in function.'],
      udf: [
        'works',
        'Loading inside the function means 20 seconds for each row. It would never end.',
      ],
      pandas: [
        'works',
        'Loading inside the function means 20 seconds for each batch of 10,000 rows.',
      ],
      map: ['best', 'Load the model once before the loop, then score every batch of the task.'],
      apply: ['works', 'It shuffles, and loads the model again for each group.'],
    },
  },
  {
    title: 'Fit a sales curve for each shop',
    best: 'apply',
    answers: {
      builtin: ['no', 'Spark can fit a straight line, but it has no function for a curve.'],
      udf: ['no', 'It sees one row per call. A curve needs all days of the shop.'],
      pandas: ['no', 'It sees a batch, which can hold parts of many shops.'],
      map: [
        'no',
        'A shop can be spread over several batches and tasks, so parts would be missing.',
      ],
      apply: [
        'best',
        'One call gets all rows of one shop. Check that the largest shop fits in memory.',
      ],
    },
  },
]
export interface ToolState {
  job: number
  solved: number
  last: { tool: Tool; verdict: Verdict } | null
}
export type ToolEvent = { type: 'use'; tool: Tool } | { type: 'next' }
export const TOOLBOX: Machine<ToolState, ToolEvent> = {
  initial: { job: 0, solved: 0, last: null },
  intro: 'Four jobs, five tools. Choose the cheapest tool that gives the right result.',
  step(s, e) {
    const job = JOBS[s.job]
    if (!job) return null
    if (e.type === 'next')
      return s.last?.verdict === 'best' && s.job < JOBS.length - 1
        ? {
            state: { ...s, job: s.job + 1, last: null },
            note: `Next job: ${JOBS[s.job + 1]?.title}.`,
          }
        : null
    if (s.last?.verdict === 'best') return null
    const [verdict, note] = job.answers[e.tool]
    return {
      state: {
        ...s,
        last: { tool: e.tool, verdict },
        solved: s.solved + (verdict === 'best' ? 1 : 0),
      },
      note,
    }
  },
  next(s) {
    const job = JOBS[s.job]
    if (!job) return null
    if (s.last?.verdict !== 'best') return { type: 'use', tool: job.best }
    return s.job < JOBS.length - 1 ? { type: 'next' } : null
  },
}

// ---------- 14: tests ----------

export type Run = 'prod' | 'test'
export function jobLayers(run: Run): Case {
  const prod = run === 'prod'
  return {
    code: prod ? ['spark-submit job.py \\', '  --date 2026-03-01'] : ['pytest test_job.py'],
    tables: [
      table(
        prod ? 'The nightly job' : 'The unit test',
        ['Part', 'What is used'],
        [
          row(['read', prod ? '40 million rows from Parquet' : 'five rows written in the test']),
          row(['only_paid, daily_total', 'the same functions'], 'active'),
          row(['write', prod ? 'the table daily_revenue' : 'nothing: compare with expected rows']),
        ],
      ),
    ],
    note: prod
      ? 'main reads and writes. The logic in the middle knows no path.'
      : 'The test replaces both ends and runs the same logic in seconds.',
  }
}

export type Change =
  'order' | 'checked' | 'twice' | 'tiny' | 'cent' | 'bigint' | 'notnull' | 'empty'
interface ChangeInfo {
  label: string
  /** The two rows of the result: id, name, x. */
  rows: readonly (readonly [number, string, string])[]
  schema?: string
  expected?: readonly (readonly [number, string, string])[]
  error: 'DIFFERENT_ROWS' | 'DIFFERENT_SCHEMA' | null
  why: string
}
const BASE = [
  [1, 'a', '1.0'],
  [2, 'b', '2.0'],
] as const
export const CHANGES: Record<Change, ChangeInfo> = {
  order: {
    label: 'Other row order',
    rows: [BASE[1], BASE[0]],
    error: null,
    why: 'Rows of a DataFrame have no fixed order, so the order is ignored.',
  },
  checked: {
    label: 'Other order, checkRowOrder',
    rows: [BASE[1], BASE[0]],
    error: 'DIFFERENT_ROWS',
    why: 'With checkRowOrder=True the rows are compared one by one.',
  },
  twice: {
    label: 'One row twice',
    rows: [...BASE, BASE[1]],
    error: 'DIFFERENT_ROWS',
    why: 'Duplicates count. A join that doubles rows is found.',
  },
  tiny: {
    label: '1.000000001 for 1.0',
    rows: [[1, 'a', '1.000000001'], BASE[1]],
    error: null,
    why: 'Doubles are compared with a small tolerance.',
  },
  cent: {
    label: '1.01 for 1.0',
    rows: [[1, 'a', '1.01'], BASE[1]],
    error: 'DIFFERENT_ROWS',
    why: 'The difference is larger than the tolerance.',
  },
  bigint: {
    label: 'BIGINT for INT',
    rows: BASE,
    schema: 'id BIGINT, name STRING, x DOUBLE',
    error: 'DIFFERENT_SCHEMA',
    why: 'The values are equal, but the types are not.',
  },
  notnull: {
    label: 'NOT NULL column',
    rows: BASE,
    schema: 'id INT NOT NULL, name STRING, x DOUBLE',
    error: null,
    why: 'Whether a column may be NULL is ignored by default.',
  },
  empty: {
    label: 'Empty text for NULL',
    rows: [[1, '""', '1.0'], BASE[1]],
    expected: [[1, 'NULL', '1.0'], BASE[1]],
    error: 'DIFFERENT_ROWS',
    why: 'An empty text is a value, and NULL is none.',
  },
}
export const CHANGE_IDS = Object.keys(CHANGES) as Change[]
export interface TestState {
  ran: boolean
}
export type TestEvent = { type: 'run' }
const testMachine = (c: Change) => {
  const { error, why } = CHANGES[c]
  return predictOnce<TestState, TestEvent>(
    {
      initial: { ran: false },
      intro: 'Compare the result with the expected rows. Then run the test.',
      step: (s) =>
        s.ran
          ? null
          : {
              state: { ran: true },
              note: `${error ? `The test fails with ${error}.` : 'The test passes.'} ${why}`,
            },
      next: (s) => (s.ran ? null : { type: 'run' }),
    },
    {
      ask: (s) =>
        s.ran
          ? null
          : {
              text: 'Does assertDataFrameEqual accept this result?',
              options: ['It passes', 'It fails'],
              answer: error ? 'It fails' : 'It passes',
              why,
            },
      decides: () => true,
    },
  )
}
export const TESTS = Object.fromEntries(CHANGE_IDS.map((c) => [c, testMachine(c)])) as Record<
  Change,
  ReturnType<typeof testMachine>
>
export function testTables(c: Change): TableData[] {
  const { rows, schema, expected } = CHANGES[c]
  const cols = ['id', 'name', 'x']
  return [
    table(
      `result: ${schema ?? 'id INT, name STRING, x DOUBLE'}`,
      cols,
      rows.map((r) => row(r)),
    ),
    table(
      'expected: id INT, name STRING, x DOUBLE',
      cols,
      (expected ?? BASE).map((r) => row(r)),
    ),
  ]
}
