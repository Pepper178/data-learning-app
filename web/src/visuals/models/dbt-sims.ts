// The See simulations of the dbt topic, as pure machines.
import type { Machine } from '../kit/sim'
import { NODES, parentsOf, STATUSES, sumLine, type Node } from './dbt-views'
import { row, table, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

const each = <K extends string, V>(keys: readonly K[], make: (k: K) => V) =>
  Object.fromEntries(keys.map((k) => [k, make(k)])) as Record<K, V>
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

// ---------- 01: what a run does ----------

export interface StepsState {
  at: number
  raw: number
  /** Orders in the stored table; null before the first run. */
  stored: number | null
  view: boolean
}
export type StepsEvent = { type: 'step' | 'row' }
export const RUN_STEPS: Machine<StepsState, StepsEvent> = {
  initial: { at: 0, raw: 3, stored: null, view: false },
  intro: 'The raw data has 3 orders. The project has a view and a table. Start dbt run.',
  step(s, e) {
    if (e.type === 'row') {
      if (s.raw >= 5) return null
      const raw = s.raw + 1
      return {
        state: { ...s, raw },
        note: s.view
          ? `Another tool loads order ${raw}. The view shows it at once. The table waits for the next run.`
          : `Another tool loads order ${raw}. dbt has no part in this.`,
      }
    }
    const at = s.at === 4 ? 1 : s.at + 1
    return {
      state: {
        ...s,
        at,
        view: s.view || at === 2,
        stored: at === 3 ? s.raw : s.stored,
      },
      note: [
        'dbt reads the files, runs the Jinja, and finds that revenue needs stg_orders. The database has done nothing yet.',
        'dbt sends create view. The database stores the query, and no rows.',
        `dbt sends create table. The database computes ${many(s.raw, 'order')} and stores the result.`,
        'dbt writes its report and ends. The view and the table stay in the database without it.',
      ][at - 1] as string,
    }
  },
  next(s) {
    if (s.at < 4) return { type: 'step' }
    if (s.raw === 3) return { type: 'row' }
    return s.stored === s.raw ? null : { type: 'step' }
  },
}

// ---------- 02: schemas ----------

export const PLACES = ['dev_ana', 'ci_pr_482', 'prod'] as const
export type Place = (typeof PLACES)[number]
export interface PlaceState {
  ana: 1 | 2
  main: 1 | 2
  built: Record<Place, 0 | 1 | 2>
}
export type PlaceEvent = { type: 'edit' | 'dev' | 'ci' | 'merge' | 'prod' }
export const SCHEMAS: Machine<PlaceState, PlaceEvent> = {
  initial: { ana: 1, main: 1, built: { dev_ana: 0, ci_pr_482: 0, prod: 1 } },
  intro: 'Production has version 1 of customer_revenue. Ana wants to change the model.',
  step(s, e) {
    const build = (place: Place, version: 1 | 2, note: string) => ({
      state: { ...s, built: { ...s.built, [place]: version } },
      note,
    })
    switch (e.type) {
      case 'edit':
        return s.ana === 2
          ? null
          : {
              state: { ...s, ana: 2 },
              note: 'Ana writes version 2 on her branch. No table has changed.',
            }
      case 'dev':
        return build(
          'dev_ana',
          s.ana,
          `dbt build with the target dev: version ${s.ana} is in dev_ana. Only Ana sees it.`,
        )
      case 'ci':
        return build(
          'ci_pr_482',
          s.ana,
          `The pull request builds version ${s.ana} in a schema of its own. Production is untouched.`,
        )
      case 'merge':
        if (s.main === 2 || s.ana === 1) return null
        if (s.built.ci_pr_482 !== 2)
          return {
            state: { ...s },
            note: 'Git refuses the merge: the check of the pull request is not green for version 2.',
          }
        return {
          state: { ...s, main: 2 },
          note: 'Version 2 is on main. The tables in prod still have version 1, until the job runs.',
        }
      case 'prod':
        return build(
          'prod',
          s.main,
          `The nightly job builds main with the target prod: version ${s.main}.`,
        )
    }
  },
  next(s) {
    if (s.ana === 1) return { type: 'edit' }
    if (s.built.dev_ana !== 2) return { type: 'dev' }
    if (s.built.ci_pr_482 !== 2) return { type: 'ci' }
    if (s.main === 1) return { type: 'merge' }
    return s.built.prod === 2 ? null : { type: 'prod' }
  },
}

// ---------- 03: a failure and what it skips ----------

export type Broken = 'stg_orders' | 'stg_customers' | 'customer_revenue'
export const BROKEN: readonly Broken[] = ['stg_orders', 'stg_customers', 'customer_revenue']
export type NodeState = 'open' | 'built' | 'failed' | 'skipped'
export interface FailState {
  nodes: Record<Node, NodeState>
  fixed: boolean
  retried: boolean
}
export type FailEvent = { type: 'next' | 'fix' | 'retry' }
const openNodes = Object.fromEntries(NODES.map((n) => [n, 'open'])) as Record<Node, NodeState>
const countOf = (s: FailState, x: NodeState) => NODES.filter((n) => s.nodes[n] === x).length
export const skipped = (s: FailState) => countOf(s, 'skipped')
const nextOpen = (s: FailState) => NODES.find((n) => s.nodes[n] === 'open')
export const SKIPS: Record<Broken, number> = {
  stg_orders: 2,
  stg_customers: 1,
  customer_revenue: 0,
}
export const FAILS = each(BROKEN, (broken) =>
  predictOnce<FailState, FailEvent>(
    {
      initial: { nodes: openNodes, fixed: false, retried: false },
      intro: `There is an error in ${broken}. Start dbt build.`,
      step(s, e) {
        const n = nextOpen(s)
        if (e.type === 'fix')
          return n || s.fixed
            ? null
            : {
                state: { ...s, fixed: true },
                note: `You repair ${broken}. Nothing has been built yet.`,
              }
        if (e.type === 'retry') {
          if (n || s.retried || !s.fixed) return null
          const nodes = Object.fromEntries(
            NODES.map((x) => [x, s.nodes[x] === 'built' ? 'built' : 'open']),
          ) as Record<Node, NodeState>
          return {
            state: { ...s, nodes, retried: true },
            note: `dbt retry takes only what failed or was skipped: ${many(NODES.length - countOf(s, 'built'), 'model')}. The others stay as they are.`,
          }
        }
        if (!n) return null
        const bad = parentsOf(n).filter((p) => s.nodes[p] === 'failed' || s.nodes[p] === 'skipped')
        const result: NodeState =
          bad.length > 0 ? 'skipped' : n === broken && !s.fixed ? 'failed' : 'built'
        const reads = parentsOf(n)
        return {
          state: { ...s, nodes: { ...s.nodes, [n]: result } },
          note:
            result === 'skipped'
              ? `${n} is skipped, because it reads ${bad.join(', ')}. Its old table stays.`
              : result === 'failed'
                ? `${n} fails. dbt goes on with the models that do not need it.`
                : `${n} is built.${reads.length ? ` All that it reads is there: ${reads.join(', ')}.` : ' It reads only raw data.'}`,
        }
      },
      next: (s) =>
        nextOpen(s)
          ? { type: 'next' }
          : !s.fixed
            ? { type: 'fix' }
            : !s.retried
              ? { type: 'retry' }
              : null,
    },
    {
      ask: (s) =>
        nextOpen(s) === 'countries' && !s.fixed
          ? {
              text: `${broken} fails. How many models are skipped?`,
              options: ['0', '1', '2', '3'],
              answer: String(SKIPS[broken]),
              why: {
                stg_orders: 'fct_orders and customer_revenue both read it.',
                stg_customers: 'Only customer_revenue reads it.',
                customer_revenue: 'No other model reads it.',
              }[broken],
            }
          : null,
      decides: (e, s) => e.type === 'next' && nextOpen(s) === 'customer_revenue',
    },
  ),
)

// ---------- 04: incremental ----------

export type Window = 'hour' | 'days'
export const WINDOWS: Record<Window, { label: string; sql: string; days: number }> = {
  hour: { label: 'Look back 1 hour', sql: "'1 hour'", days: 0 },
  days: { label: 'Look back 3 days', sql: "'3 days'", days: 3 },
}
export const WINDOW_IDS = Object.keys(WINDOWS) as Window[]
export interface OrderRow {
  id: number
  status: 'paid' | 'open'
  /** Day in December on which the row was loaded. */
  day: number
}
export interface IncState {
  source: readonly OrderRow[]
  table: readonly OrderRow[]
  /** Rows that the last run read. */
  read: number
  last: IncEvent['type'] | null
}
export type IncEvent = { type: 'new' | 'change' | 'late' | 'run' | 'full' }
const hasRow = (rows: readonly OrderRow[], id: number) => rows.some((r) => r.id === id)
const sameRow = (a: OrderRow, b?: OrderRow) => a.status === b?.status
/** Source rows that the table lacks or has in an old version. */
export const behind = (s: IncState) =>
  s.source.filter(
    (r) =>
      !sameRow(
        r,
        s.table.find((t) => t.id === r.id),
      ),
  ).length
export const INCS = each(WINDOW_IDS, (w): Machine<IncState, IncEvent> => ({
  initial: {
    source: [
      { id: 1, status: 'paid', day: 1 },
      { id: 2, status: 'open', day: 1 },
      { id: 3, status: 'paid', day: 2 },
    ],
    table: [],
    read: 0,
    last: null,
  },
  intro:
    'Three orders are in stg_orders, and the table fct_orders does not exist yet. Run the model.',
  step(s, e) {
    const add = (r: OrderRow, note: string) => ({
      state: { ...s, source: [...s.source, r], last: e.type },
      note,
    })
    switch (e.type) {
      case 'new':
        return hasRow(s.source, 4)
          ? null
          : add({ id: 4, status: 'paid', day: 3 }, 'Order 4 is loaded on 3 December.')
      case 'late':
        return hasRow(s.source, 5)
          ? null
          : add(
              { id: 5, status: 'paid', day: 1 },
              'Order 5 appears only now, but it carries the load time of 1 December.',
            )
      case 'change':
        return s.source[1]?.status === 'paid'
          ? null
          : {
              state: {
                ...s,
                source: s.source.map((r) => (r.id === 2 ? { id: 2, status: 'paid', day: 3 } : r)),
                last: e.type,
              },
              note: 'Order 2 is paid now, and it is loaded again on 3 December.',
            }
      case 'run':
      case 'full': {
        const all = e.type === 'full' || s.table.length === 0
        const limit = Math.max(0, ...s.table.map((r) => r.day)) - WINDOWS[w].days
        const batch = all ? s.source : s.source.filter((r) => r.day >= limit)
        const kept = all ? [] : s.table.filter((t) => !hasRow(batch, t.id))
        const state: IncState = {
          ...s,
          table: [...kept, ...batch].sort((a, b) => a.id - b.id),
          read: batch.length,
          last: e.type,
        }
        const lost = behind(state)
        return {
          state,
          note: `${
            e.type === 'full'
              ? `The table is built from the start with ${many(batch.length, 'row')}.`
              : all
                ? `The first run loads everything: ${many(batch.length, 'row')}.`
                : `The run reads ${many(batch.length, 'row')} from ${Math.max(limit, 1)} December on, and merges by order_id.`
          }${lost ? ` ${many(lost, 'order')} is still missing, and dbt reports success.` : ' The table is right.'}`,
        }
      }
    }
  },
  next(s) {
    if (s.table.length === 0) return { type: 'run' }
    if (!hasRow(s.source, 4)) return { type: 'new' }
    if (s.source[1]?.status !== 'paid') return { type: 'change' }
    if (!hasRow(s.source, 5)) return behind(s) ? { type: 'run' } : { type: 'late' }
    if (behind(s)) return s.last === 'run' ? { type: 'full' } : { type: 'run' }
    return null
  },
}))

// ---------- 05: build, or run and then test ----------

export type Job = 'build' | 'run'
export const JOBS: readonly Job[] = ['build', 'run']
export interface JobState {
  at: number
  fixed: boolean
  report: number
}
export type JobEvent = { type: 'next' | 'fix' | 'again' }
export const YESTERDAY = 50
export const DOUBLED = 110
export const TODAY = 80
export const JOB_RUNS = each(JOBS, (job) =>
  predictOnce<JobState, JobEvent>(
    {
      initial: { at: 0, fixed: false, report: YESTERDAY },
      intro: `The report shows ${YESTERDAY}, the revenue of yesterday. In the night, order 3 over 30 was loaded twice.`,
      step(s, e) {
        if (e.type === 'fix')
          return s.at !== 3 || s.fixed
            ? null
            : {
                state: { ...s, fixed: true },
                note: 'The doubled row is removed from the raw data.',
              }
        if (e.type === 'again')
          return s.at !== 3 || !s.fixed
            ? null
            : {
                state: { ...s, at: 4, report: TODAY },
                note: `The job runs again. The test passes, and the report shows ${TODAY}, which is right.`,
              }
        if (s.at >= 3) return null
        const at = s.at + 1
        const report = job === 'run' && at === 2 ? DOUBLED : s.report
        return {
          state: { ...s, at, report },
          note:
            at === 1
              ? 'stg_orders is built. It has order 3 twice.'
              : job === 'build'
                ? at === 2
                  ? 'The test unique on stg_orders fails at once.'
                  : `customer_revenue is skipped. The report still shows ${YESTERDAY}: old, but right.`
                : at === 2
                  ? `customer_revenue is built from the doubled rows. The report shows ${DOUBLED}.`
                  : 'Only now the test fails. The wrong number is already in the report.',
        }
      },
      next: (s) =>
        s.at < 3 ? { type: 'next' } : s.at === 3 ? { type: s.fixed ? 'again' : 'fix' } : null,
    },
    {
      ask: (s) =>
        s.at === 0
          ? {
              text: 'What does the report show when the job has ended?',
              options: ['0', String(YESTERDAY), String(TODAY), String(DOUBLED)],
              answer: String(job === 'build' ? YESTERDAY : DOUBLED),
              why:
                job === 'build'
                  ? 'The test stops the bad rows before the mart. The old table stays.'
                  : 'All models are built first, and tested afterwards.',
            }
          : null,
      decides: (e, s) => e.type === 'next' && s.at === 2,
    },
  ),
)

// ---------- 06: history ----------

const COUNTRIES = ['VN', 'DE', 'FR', 'JP'] as const
export interface Version {
  country: string
  from: number
  to: number | null
  deleted: boolean
}
export interface HistoryState {
  day: number
  moves: number
  deleted: boolean
  /** Changes since the last snapshot. */
  unseen: number
  missed: number
  versions: readonly Version[]
}
export type HistoryEvent = { type: 'move' | 'delete' | 'snap' }
export const countryNow = (s: HistoryState) => (s.deleted ? null : COUNTRIES[s.moves])
export const HISTORY: Machine<HistoryState, HistoryEvent> = {
  initial: { day: 1, moves: 0, deleted: false, unseen: 1, missed: 0, versions: [] },
  intro: 'It is 1 December. Ana lives in VN. Nobody has taken a snapshot yet.',
  step(s, e) {
    if (s.day >= 12) return null
    const day = s.day + 1
    if (e.type === 'move') {
      if (s.deleted || s.moves === 3) return null
      return {
        state: { ...s, day, moves: s.moves + 1, unseen: s.unseen + 1 },
        note: `Ana moves to ${COUNTRIES[s.moves + 1]}. The source overwrites the old country. The history does not know it yet.`,
      }
    }
    if (e.type === 'delete') {
      if (s.deleted) return null
      return {
        state: { ...s, day, deleted: true, unseen: s.unseen + 1 },
        note: 'The row of Ana is deleted in the source.',
      }
    }
    if (s.unseen === 0)
      return { state: { ...s, day }, note: 'The snapshot finds no change, so it adds nothing.' }
    const lost = s.unseen - 1
    const last = s.versions.at(-1)
    const country = countryNow(s) ?? last?.country
    const closed = s.versions.map((v) => (v.to === null ? { ...v, to: day } : v))
    // A row that was deleted before the first snapshot leaves no trace.
    const versions =
      country === undefined
        ? closed
        : [...closed, { country, from: day, to: null, deleted: s.deleted }]
    return {
      state: { ...s, day, unseen: 0, missed: s.missed + lost, versions },
      note: `The snapshot sees the state of today. ${
        country === undefined
          ? 'Ana is gone, and the history never knew her row.'
          : last
            ? 'It ends the last version and adds a new one.'
            : 'It adds the first version.'
      }${lost ? ` ${many(lost, 'change')} in between ${lost === 1 ? 'was' : 'were'} never seen.` : ''}`,
    }
  },
  next(s) {
    if (s.day >= 12) return null
    if (s.moves === 2 && s.unseen > 0 && !s.deleted) return { type: 'move' }
    if (s.unseen > 0) return { type: 'snap' }
    if (s.deleted) return null
    return s.moves < 3 ? { type: 'move' } : { type: 'delete' }
  },
}
export const historyTable = (s: HistoryState): TableData =>
  table(
    'customers_history',
    ['country', 'from', 'to'],
    s.versions.map((v) => {
      const cells = [v.country, `${v.from} Dec`, v.to === null ? '(empty)' : `${v.to} Dec`]
      return v.deleted
        ? row(cells, 'stale', 'deleted')
        : v.to === null
          ? row(cells, 'active', 'current')
          : row(cells, undefined, 'old')
    }),
    'no version yet',
  )

// ---------- 07: Jinja, line by line ----------

export interface JinjaState {
  /** How many statuses the list has. */
  count: number
  at: number
}
export type JinjaEvent = { type: 'line' | 'add' }
export const jinjaTemplate = (count: number) => [
  `{% set statuses=[${
    count === 3
      ? '…3 values'
      : STATUSES.slice(0, count)
          .map((x) => `'${x}'`)
          .join(',')
  }] %}`,
  'select customer_id',
  '{% for s in statuses %}',
  '  , sum(amount) filter (where',
  "      status = '{{ s }}')",
  '{% endfor %}',
  "from {{ ref('stg_orders') }}",
  'group by 1',
]
export const jinjaSteps = (count: number) => 4 + count
/** The template lines that step `at` works on. */
export const jinjaCurrent = (count: number, at: number): number[] =>
  at === 0
    ? []
    : at === 1
      ? [0]
      : at === 2
        ? [1]
        : at < 3 + count
          ? [2, 3, 4]
          : at === 3 + count
            ? [5]
            : [6, 7]
export const jinjaOutput = (count: number, at: number): string[] => [
  ...(at >= 2 ? ['select customer_id'] : []),
  ...STATUSES.slice(0, Math.max(0, Math.min(count, at - 2))).flatMap(sumLine),
  ...(at >= jinjaSteps(count) ? ['from "dev"."stg_orders"', 'group by 1'] : []),
]
export const JINJA: Machine<JinjaState, JinjaEvent> = {
  initial: { count: 2, at: 0 },
  intro: 'The template has 8 lines and a list with two statuses. The SQL is still empty.',
  step(s, e) {
    if (e.type === 'add')
      return s.count === 3
        ? null
        : {
            state: { count: 3, at: 0 },
            note: 'You add cancelled to the list, one word. dbt starts from the first line again.',
          }
    if (s.at >= jinjaSteps(s.count)) return null
    const at = s.at + 1
    const turn = at - 2
    return {
      state: { ...s, at },
      note:
        at === 1
          ? 'set stores the list. A statement with {% %} writes nothing.'
          : at === 2
            ? 'This line has no Jinja, so it goes to the SQL as it is.'
            : turn <= s.count
              ? `Turn ${turn} of the loop: s is ${STATUSES[turn - 1]}, and two lines are written.`
              : turn === s.count + 1
                ? 'The list is used up, so the loop ends.'
                : 'ref becomes the full name for your target. The SQL is ready for the database.',
    }
  },
  next: (s) =>
    s.at < jinjaSteps(s.count) ? { type: 'line' } : s.count === 2 ? { type: 'add' } : null,
}

// ---------- 08: a renamed column ----------

export type Design = 'staging' | 'direct'
export const DESIGNS: readonly Design[] = ['direct', 'staging']
export const MARTS = ['fct_orders', 'fct_returns', 'daily_sales', 'customer_revenue'] as const
export interface RenameState {
  renamed: boolean
  fixed: number
}
export type RenameEvent = { type: 'rename' | 'fix' }
export const repairs = (d: Design) => (d === 'staging' ? 1 : MARTS.length)
export const RENAMES = each(DESIGNS, (d) =>
  predictOnce<RenameState, RenameEvent>(
    {
      initial: { renamed: false, fixed: 0 },
      intro:
        d === 'staging'
          ? 'Four marts read stg_orders. Only stg_orders reads the raw table.'
          : 'Four marts read the raw table directly. Each one has its own cleaning.',
      step(s, e) {
        if (e.type === 'rename')
          return s.renamed
            ? null
            : {
                state: { ...s, renamed: true },
                note: `The raw column amount is now called total. ${
                  d === 'staging'
                    ? 'stg_orders fails, and the marts are skipped.'
                    : 'All four marts fail.'
                }`,
              }
        if (!s.renamed || s.fixed >= repairs(d)) return null
        const fixed = s.fixed + 1
        return {
          state: { ...s, fixed },
          note:
            d === 'staging'
              ? 'One line in stg_orders: total as amount. All four marts work again, without a change.'
              : `${MARTS[s.fixed]} is repaired. ${fixed < MARTS.length ? `${many(MARTS.length - fixed, 'mart')} to go.` : 'That was the last one, if nobody has forgotten another.'}`,
        }
      },
      next: (s) =>
        !s.renamed ? { type: 'rename' } : s.fixed < repairs(d) ? { type: 'fix' } : null,
    },
    {
      ask: (s) =>
        s.renamed && s.fixed === 0
          ? {
              text: 'How many files must you change?',
              options: ['1', '2', '4', '5'],
              answer: String(repairs(d)),
              why:
                d === 'staging'
                  ? 'Only stg_orders knows the raw name.'
                  : 'Each mart uses the raw name.',
            }
          : null,
      decides: (e, s) => e.type === 'fix' && s.fixed === repairs(d) - 1,
    },
  ),
)

// ---------- 09: one task or Cosmos ----------

export type Runner = 'one' | 'cosmos'
export const RUNNERS: readonly Runner[] = ['one', 'cosmos']
export interface RetryState {
  at: number
}
export interface RetryEvent {
  type: 'go'
}
const FAILING: Node = 'fct_orders'
export const lastStep: Record<Runner, number> = { one: 2, cosmos: 3 }
/** Models that dbt has worked on so far, and how often dbt was started. */
export const effort = (r: Runner, at: number) =>
  r === 'one'
    ? { models: at * NODES.length, starts: at }
    : { models: [0, 3, 5, 6][at] ?? 0, starts: [0, 3, 5, 6][at] ?? 0 }
export function airflowTable(r: Runner, at: number): TableData {
  if (r === 'one')
    return table(
      'Tasks in Airflow',
      ['Task', 'Try'],
      [
        at === 0
          ? row(['dbt', '–'], undefined, 'waiting')
          : at === 1
            ? row(['dbt', 1], 'failed', 'failed')
            : row(['dbt', 2], 'active', 'success'),
      ],
    )
  return table(
    'Tasks in Airflow',
    ['Task', 'Try'],
    NODES.map((n) => {
      const ready = parentsOf(n).length === 0 ? at >= 1 : at >= 2
      if (!ready) return row([n, '–'], undefined, 'waiting')
      if (n !== FAILING) return row([n, 1], 'active', 'success')
      return at === 2 ? row([n, 1], 'failed', 'failed') : row([n, 2], 'active', 'success')
    }),
  )
}
export const RETRIES = each(RUNNERS, (r) =>
  predictOnce<RetryState, RetryEvent>(
    {
      initial: { at: 0 },
      intro: 'Five models. The database will drop the connection once, while fct_orders is built.',
      step(s) {
        if (s.at >= lastStep[r]) return null
        const at = s.at + 1
        return {
          state: { at },
          note:
            r === 'one'
              ? ([
                  'dbt build works on all five models, and fct_orders fails. The whole task is red. Which model it was stands only in the log.',
                  'Airflow starts the task again. dbt builds all five models once more, also the four that were fine.',
                ][at - 1] as string)
              : ([
                  'The three models without a parent run side by side, each as a task of its own.',
                  'customer_revenue is green, and fct_orders is red. You see at once which one failed.',
                  'Airflow repeats only fct_orders. The other tasks stay green.',
                ][at - 1] as string),
        }
      },
      next: (s) => (s.at < lastStep[r] ? { type: 'go' } : null),
    },
    {
      ask: (s) =>
        s.at === lastStep[r] - 1
          ? {
              text: 'How many models does the retry build?',
              options: ['1', '2', '4', '5'],
              answer: r === 'one' ? '5' : '1',
              why:
                r === 'one'
                  ? 'Airflow knows one task, and dbt build starts from the beginning.'
                  : 'Only the task of fct_orders has failed.',
            }
          : null,
      decides: (_, s) => s.at === lastStep[r] - 1,
    },
  ),
)
