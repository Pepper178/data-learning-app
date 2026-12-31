// The small views of the dbt topic. Results come from dbt Core 1.12.8 with Postgres 17.12, and
// from Cosmos 1.16.1 in Airflow 3.4.0, on 2026-12-31.
import { row, table, type Case } from './model-parts'

export type Kind = 'view' | 'table'
export function modelCompile(kind: Kind): Case {
  return {
    code: [
      '-- you write',
      'select id as order_id, amount',
      'from raw.orders',
      '-- dbt sends',
      `create ${kind} dev.paid_orders${kind === 'table' ? '__tmp' : ''}`,
      'as (select id as order_id, …)',
      ...(kind === 'table' ? ['alter table … rename to', '  paid_orders'] : []),
    ],
    tables: [
      table(
        'In the database',
        ['Object', 'Stores'],
        [
          kind === 'view'
            ? row(['paid_orders', 'the query'], 'new', 'view')
            : row(['paid_orders', 'the rows'], 'new', 'table'),
        ],
      ),
    ],
    note:
      kind === 'view'
        ? 'The database keeps only the query. It runs each time somebody reads the view.'
        : 'dbt fills a new table first and then swaps the names, so readers never see half a table.',
  }
}

export type Schema = 'dev' | 'dev-marts' | 'prod-marts'
export function customSchema(pick: Schema): Case {
  const prod = pick === 'prod-marts'
  const own = pick !== 'dev'
  const target = prod ? 'prod' : 'dev'
  return {
    code: [
      '# profiles.yml',
      `${target}: {schema: ${target}, …}`,
      '# dbt_project.yml',
      'marts:',
      own ? '  +schema: marts' : '  # no +schema',
    ],
    tables: [
      table(
        'Where revenue is built',
        ['Schema', 'Table'],
        [row([own ? `${target}_marts` : target, 'revenue'], 'new', 'here')],
      ),
    ],
    note: own
      ? `The schema of the target comes first: ${target} + marts. So dev and prod never share a table.`
      : 'Without a schema of its own, the model is built in the schema of the target.',
  }
}

/** The models of the example project and what each one reads. */
export const PARENTS = {
  countries: [],
  stg_customers: [],
  stg_orders: [],
  fct_orders: ['stg_orders'],
  customer_revenue: ['countries', 'stg_customers', 'stg_orders'],
} as const satisfies Record<string, readonly string[]>
export type Node = keyof typeof PARENTS
export const NODES = Object.keys(PARENTS) as Node[]
export const parentsOf = (n: Node): readonly Node[] => PARENTS[n]
/** Short enough for a phone: the three models are the first three rows. */
export const readsText = (n: Node) =>
  parentsOf(n).length > 2 ? 'the first three' : parentsOf(n).join(', ') || 'raw data'
export const childrenOf = (n: Node) => NODES.filter((c) => parentsOf(c).includes(n))

export type Selection = 'one' | 'after' | 'before' | 'path'
const SELECT: Record<Selection, { text: string; nodes: readonly Node[]; note: string }> = {
  one: {
    text: 'stg_orders',
    nodes: ['stg_orders'],
    note: 'Only the model itself. The tables behind it keep their old rows.',
  },
  after: {
    text: 'stg_orders+',
    nodes: ['stg_orders', ...childrenOf('stg_orders')],
    note: 'The plus behind the name adds all that uses the model. This is what you need after a change.',
  },
  before: {
    text: '+customer_revenue',
    nodes: [...parentsOf('customer_revenue'), 'customer_revenue'],
    note: 'The plus before the name adds all that the model needs.',
  },
  path: {
    text: 'path:models/marts',
    nodes: ['fct_orders', 'customer_revenue'],
    note: 'All models of a folder, and nothing before or after them.',
  },
}
export const SELECTIONS = Object.keys(SELECT) as Selection[]
export const selectText = (s: Selection) => SELECT[s].text
export const selected = (s: Selection) => SELECT[s].nodes
export function selectNodes(s: Selection): Case {
  return {
    code: ['dbt build --select', `  ${SELECT[s].text}`],
    tables: [
      table(
        'The project',
        ['Model', 'reads'],
        NODES.map((n) => {
          const cells = [n, readsText(n)]
          return selected(s).includes(n)
            ? row(cells, 'active', 'built')
            : row(cells, 'stale', 'left out')
        }),
      ),
    ],
    note: SELECT[s].note,
  }
}

export type Material = 'view' | 'table' | 'incremental' | 'ephemeral'
export const MATERIALS: readonly Material[] = ['view', 'table', 'incremental', 'ephemeral']
export function materializations(m: Material): Case {
  const [stored, perRun, perRead] = {
    view: ['the query', 'almost none', 'the whole query'],
    table: ['all rows', 'all rows again', 'read the rows'],
    incremental: ['all rows', 'only new rows', 'read the rows'],
    ephemeral: ['nothing', 'none', 'not possible'],
  }[m] as [string, string, string]
  return {
    code: ['{{ config(', `    materialized='${m}'`, ') }}', 'select …'],
    tables: [
      table(
        'What it costs',
        ['Question', 'Answer'],
        [
          row(['Stored in the database', stored]),
          row(['Work in each dbt run', perRun]),
          row(['Work for each reader', perRead]),
        ],
      ),
    ],
    note: {
      view: 'Good for staging: always up to date, and nothing is stored twice.',
      table: 'Good for marts: computed once, and read quickly many times.',
      incremental: 'For very large tables. Faster runs, but more difficult logic.',
      ephemeral: 'The query is copied into the models that use it. You cannot look at it alone.',
    }[m],
  }
}

export type TestKind = 'unique' | 'not_null' | 'accepted'
export function testQuery(kind: TestKind): Case {
  const bad = {
    unique: [row(['2', '2 times'], 'failed', 'bad')],
    not_null: [row(['NULL', 'paid'], 'failed', 'bad')],
    accepted: [row(['3', 'refunded'], 'failed', 'bad')],
  }[kind]
  return {
    code: {
      unique: [
        'select order_id, count(*)',
        'from stg_orders',
        'group by order_id',
        'having count(*) > 1',
      ],
      not_null: ['select * from stg_orders', 'where order_id is null'],
      accepted: [
        'select * from stg_orders',
        'where status not in',
        "  ('paid', 'open', 'cancelled')",
      ],
    }[kind],
    tables: [
      table(
        'stg_orders',
        ['order_id', 'status'],
        [
          row(['1', 'paid']),
          row(['2', 'open']),
          row(['2', 'open']),
          row(['3', 'refunded']),
          row(['NULL', 'paid']),
        ],
      ),
      table('What the test finds', ['order_id', kind === 'unique' ? 'count' : 'status'], bad),
    ],
    note: {
      unique: 'One key appears twice, so the test fails with 1 result.',
      not_null: 'One row has no key, so the test fails with 1 result.',
      accepted: 'refunded is not in the list. Maybe the list is old, and maybe the row is wrong.',
    }[kind],
  }
}

export type Deletes = 'ignore' | 'invalidate' | 'new_record'
export const DELETES: readonly Deletes[] = ['ignore', 'invalidate', 'new_record']
export function snapshotDelete(d: Deletes): Case {
  const extra = d === 'new_record'
  const old = [2, 'ben', d === 'ignore' ? '(empty)' : '20 Dec']
  return {
    code: ['config:', '  unique_key: id', '  strategy: check', `  hard_deletes: ${d}`],
    tables: [
      table(
        'ben was deleted on 20 December',
        extra ? ['id', 'valid_to', 'deleted'] : ['id', 'name', 'valid_to'],
        extra
          ? [
              row([2, '20 Dec', 'False'], 'stale', 'ended'),
              row([2, '(empty)', 'True'], 'new', 'new'),
            ]
          : [d === 'ignore' ? row(old, 'failed', 'looks active') : row(old, 'stale', 'ended')],
      ),
    ],
    note: {
      ignore: 'The default. Nothing changes, so ben counts as a customer forever.',
      invalidate: 'The last version gets an end. You see that ben is gone, and since when.',
      new_record:
        'A new version says that ben was deleted. If ben comes back, you see that as well.',
    }[d],
  }
}

export const STATUSES = ['paid', 'open', 'cancelled'] as const
export type Count = '1' | '2' | '3'
export const sumLine = (s: string) => [`  , sum(amount) filter (where`, `      status = '${s}')`]
export function jinjaLoop(count: Count): Case {
  const list = STATUSES.slice(0, Number(count))
  return {
    code: [
      '-- what the database gets',
      'select customer_id',
      ...list.flatMap(sumLine),
      'from dev.stg_orders',
      'group by 1',
    ],
    tables: [
      table(
        'Lines',
        ['Text', 'Lines'],
        [row(['the loop in your file', 3]), row(['the sums in the SQL', list.length * 2])],
      ),
    ],
    note: `The list has ${list.length} ${list.length === 1 ? 'status' : 'statuses'}. The loop in your file stays the same.`,
  }
}

export type Arrow = 'stg-source' | 'mart-stg' | 'mart-source' | 'stg-mart'
export function layerRules(a: Arrow): Case {
  const [file, from, ok] = {
    'stg-source': ['stg_orders.sql', "source('raw', 'orders')", true],
    'mart-stg': ['fct_orders.sql', "ref('stg_orders')", true],
    'mart-source': ['fct_orders.sql', "source('raw', 'orders')", false],
    'stg-mart': ['stg_orders.sql', "ref('fct_orders')", false],
  }[a] as [string, string, boolean]
  return {
    code: [`-- ${file}`, 'select … from', `  {{ ${from} }}`],
    tables: [
      table(
        'Review',
        ['Model', 'reads'],
        [
          row(
            [file.replace('.sql', ''), from.includes('raw') ? 'raw.orders' : from.slice(5, -2)],
            ok ? 'active' : 'failed',
            ok ? 'fine' : 'change it',
          ),
        ],
      ),
    ],
    note: {
      'stg-source': 'This is the only layer that touches the raw data.',
      'mart-stg': 'The mart gets clean names and types, like all others.',
      'mart-source':
        'dbt allows it, but the cleaning in staging is skipped, and a renamed column breaks one more file.',
      'stg-mart': 'The arrow points backwards. Sooner or later it becomes a circle, and dbt stops.',
    }[a],
  }
}

export type Behavior = 'AFTER_EACH' | 'BUILD' | 'AFTER_ALL' | 'NONE'
export const BEHAVIORS: readonly Behavior[] = ['AFTER_EACH', 'BUILD', 'AFTER_ALL', 'NONE']
export function cosmosTasks(b: Behavior): Case {
  const tasks: Record<Behavior, readonly (readonly [string, string])[]> = {
    AFTER_EACH: [
      ['stg_orders.run', 'model'],
      ['stg_orders.test', 'data tests'],
      ['customer_revenue_run', 'model'],
    ],
    BUILD: [
      ['stg_orders_model_build', 'model + tests'],
      ['customer_revenue_model_build', 'model + tests'],
    ],
    AFTER_ALL: [
      ['stg_orders_run', 'model'],
      ['customer_revenue_run', 'model'],
      ['shop_test', 'tests'],
    ],
    NONE: [
      ['stg_orders_run', 'model'],
      ['customer_revenue_run', 'model'],
    ],
  }
  return {
    code: ['RenderConfig(', '  test_behavior=', `    TestBehavior.${b})`],
    tables: [
      table(
        'Tasks in Airflow',
        ['Task'],
        tasks[b].map(([t, w]) => row([t], undefined, w)),
      ),
    ],
    note: {
      AFTER_EACH: 'The default. customer_revenue has only a unit test, and that gets no task.',
      BUILD: 'Fewer tasks, and the unit test of customer_revenue runs with its model.',
      AFTER_ALL: 'The tests come last, when bad rows are already in the marts.',
      NONE: 'Nothing is tested. Use it only if another job runs the tests.',
    }[b],
  }
}
