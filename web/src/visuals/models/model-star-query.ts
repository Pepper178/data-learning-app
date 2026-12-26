// The model behind de2-modeling/03-star-schema. Sources:
// https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/dimension-surrogate-key/
// .../snowflake-dimension/ and .../role-playing-dimension/ , and
// https://www.postgresql.org/docs/17/ddl-constraints.html for the foreign key refusal.
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

/** Natural keys, as the source sends them. */
export const STAGING = [
  { customer: 42, product: 'P1', amount: 60 },
  { customer: 43, product: 'P2', amount: 40 },
  { customer: 99, product: 'P1', amount: 25 },
] as const

const CUSTOMERS = [
  { key: 1, id: 42, city: 'Lyon' },
  { key: 2, id: 43, city: 'Porto' },
]
const PRODUCTS = { P1: 1, P2: 2 }

export interface Fact {
  customerKey: number | null
  productKey: number
  amount: number
}

export interface StarState {
  unknown: boolean
  facts: readonly Fact[]
  /** The report has run and shows the current tables. */
  asked: boolean
}

export type StarEvent = { type: 'load' | 'query' | 'unknown' | 'delete' }

export function byCity(s: StarState): [string, number][] {
  const sums = new Map<string, number>()
  for (const f of s.facts) {
    const city =
      f.customerKey === 0 && s.unknown
        ? 'Unknown'
        : CUSTOMERS.find((c) => c.key === f.customerKey)?.city
    if (city !== undefined) sums.set(city, (sums.get(city) ?? 0) + f.amount)
  }
  return [...sums]
}

export const reported = (s: StarState) => byCity(s).reduce((a, [, v]) => a + v, 0)
export const loaded = (s: StarState) => s.facts.reduce((a, f) => a + f.amount, 0)

const base: Machine<StarState, StarEvent> = {
  initial: { unknown: false, facts: [], asked: false },
  intro: 'Three order lines wait in staging. The dimension knows customers 42 and 43.',
  step(s, e) {
    switch (e.type) {
      case 'load': {
        const next = STAGING[s.facts.length]
        if (!next) return null
        const found = CUSTOMERS.find((c) => c.id === next.customer)?.key
        const key = found ?? (s.unknown ? 0 : null)
        const fact = { customerKey: key, productKey: PRODUCTS[next.product], amount: next.amount }
        return {
          state: { ...s, facts: [...s.facts, fact], asked: false },
          note:
            found !== undefined
              ? `Customer ${next.customer} is looked up: key ${found}. The fact stores keys, not ids.`
              : `Customer ${next.customer} is not in the dimension. The lookup gives ${key === 0 ? 'nothing, so coalesce writes key 0' : 'NULL, and the fact is stored with NULL'}.`,
        }
      }
      case 'query': {
        if (s.facts.length === 0 || s.asked) return null
        const state = { ...s, asked: true }
        const gap = loaded(s) - reported(s)
        return {
          state,
          note: `The report shows ${reported(s)} of ${loaded(s)} loaded.${gap > 0 ? ` The inner join dropped the NULL key: ${gap} is missing, with no error.` : ''}`,
        }
      }
      case 'unknown': {
        if (s.unknown) return null
        const moved = s.facts.filter((f) => f.customerKey === null).length
        return {
          state: {
            unknown: true,
            facts: s.facts.map((f) => (f.customerKey === null ? { ...f, customerKey: 0 } : f)),
            asked: false,
          },
          note: `Row 0, "Unknown", is added to dim_customer.${moved ? ' The fact with NULL now points to it.' : ''}`,
        }
      }
      case 'delete': {
        if (!s.facts.some((f) => f.customerKey === 1)) return null
        return {
          state: s,
          note: 'ERROR: update or delete on table "dim_customer" violates foreign key constraint "fact_sales_customer_key_fkey" on table "fact_sales". A referenced member stays.',
        }
      }
    }
  },
  next(s) {
    if (s.facts.length < STAGING.length) return { type: 'load' }
    if (!s.asked) return { type: 'query' }
    return s.unknown ? null : { type: 'unknown' }
  },
}

export const machine = predictOnce(base, {
  ask: (s) => {
    if (s.asked || s.facts.length < STAGING.length) return null
    return {
      text: 'what total will the report by city show?',
      options: [...new Set([reported(s), loaded(s), 0].map(String))],
      answer: String(reported(s)),
      why: 'An inner join keeps only facts whose key is found in the dimension.',
    }
  },
  decides: (e) => e.type === 'query',
  place: 'tables',
})

export function starTables(s: StarState): TableData[] {
  const last = s.facts.length - 1
  return [
    table(
      'staging',
      ['customer_id', 'product', 'amount'],
      STAGING.map((r, i) =>
        row(
          [r.customer, r.product, r.amount],
          i === s.facts.length ? 'active' : i < s.facts.length ? 'stale' : undefined,
          i === s.facts.length ? 'next' : i < s.facts.length ? 'loaded' : undefined,
        ),
      ),
    ),
    table(
      'dim_customer',
      ['key', 'customer_id', 'city'],
      [
        ...(s.unknown ? [row([0, -1, 'Unknown'], 'new')] : []),
        ...CUSTOMERS.map((c) => row([c.key, c.id, c.city])),
      ],
    ),
    table(
      'fact_sales',
      ['customer_key', 'product_key', 'amount'],
      s.facts.map((f, i) =>
        row(
          [f.customerKey ?? 'NULL', f.productKey, f.amount],
          f.customerKey === null ? 'failed' : i === last && !s.asked ? 'new' : undefined,
        ),
      ),
    ),
    ...(s.asked
      ? [
          table(
            'report: revenue by city',
            ['city', 'sum'],
            byCity(s).map((r) => row(r)),
          ),
        ]
      : []),
  ]
}

export const CODE = [
  'INSERT INTO fact_sales',
  'SELECT',
  '  coalesce(c.customer_key, 0),',
  '  p.product_key, s.amount',
  'FROM staging s',
  'LEFT JOIN dim_customer c',
  '  USING (customer_id)',
  'JOIN dim_product p',
  '  USING (product);',
  '-- the report',
  'SELECT c.city, sum(f.amount)',
  'FROM fact_sales f',
  'JOIN dim_customer c',
  '  USING (customer_key)',
  'GROUP BY c.city;',
]

/** Without row 0 the load has nothing to coalesce to. */
export const code = (unknown: boolean) =>
  unknown ? CODE : CODE.map((l) => (l.startsWith('  coalesce') ? '  c.customer_key,' : l))

export const lines = (type: string | undefined) =>
  type === 'load' ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : type === 'query' ? [10, 11, 12, 13, 14] : []

// Small views for the Learn steps.

export type KeyKind = 'natural' | 'surrogate'

export function keys(k: KeyKind): Case {
  const natural = k === 'natural'
  return {
    code: natural
      ? [
          'SELECT sum(amount) FROM fact',
          'JOIN dim USING (customer_id);',
          "-- two customers are '7'",
        ]
      : ['SELECT sum(amount) FROM fact', 'JOIN dim USING (customer_key);'],
    tables: [
      table(
        'dim',
        natural
          ? ['customer_id', 'source', 'name']
          : ['customer_key', 'customer_id', 'source', 'name'],
        natural
          ? [
              row([7, 'shop', 'Ana'], 'failed', 'same id'),
              row([7, 'outlet', 'Raj'], 'failed', 'same id'),
            ]
          : [row([1, 7, 'shop', 'Ana']), row([2, 7, 'outlet', 'Raj'])],
      ),
      table(
        'fact',
        [natural ? 'customer_id' : 'customer_key', 'amount'],
        [row([natural ? 7 : 1, 30])],
      ),
      table('result', ['sum'], [natural ? row([60], 'failed', 'doubled') : row([30])]),
    ],
    note: natural
      ? 'Two dimension rows match the sale, so it counts twice and belongs to nobody for sure.'
      : 'Each row has its own warehouse key. The source id stays as a plain column.',
  }
}

export type DateAsk = 'weekend' | 'month' | 'holiday'

const DAYS = [
  ['20260501', 'May', 'Fri', 'no', 'yes', 80],
  ['20260502', 'May', 'Sat', 'yes', 'no', 50],
  ['20260504', 'May', 'Mon', 'no', 'no', 70],
  ['20260601', 'Jun', 'Mon', 'no', 'no', 30],
] as const

export function dates(a: DateAsk): Case {
  const column = a === 'month' ? 'month' : a === 'weekend' ? 'weekend' : 'holiday'
  const at = a === 'month' ? 1 : a === 'weekend' ? 3 : 4
  const sums = new Map<string, number>()
  for (const d of DAYS) sums.set(d[at], (sums.get(d[at]) ?? 0) + d[5])
  return {
    code: [
      `SELECT d.${column}, sum(f.amount)`,
      'FROM fact_sales f',
      'JOIN dim_date d USING (date_key)',
      `GROUP BY d.${column};`,
    ],
    tables: [
      table(
        'dim_date',
        ['date_key', column],
        DAYS.map((d) => row([d[0], d[at]])),
      ),
      table(
        'result',
        [column, 'sum'],
        [...sums].map((r) => row(r)),
      ),
    ],
    note:
      a === 'holiday'
        ? 'May 1 is a holiday in this example company. No date function knows that.'
        : 'The words come from the calendar table, so every report agrees on them.',
  }
}

export type Shape = 'star' | 'snowflake'

export function shape(k: Shape): Case {
  const star = k === 'star'
  return {
    code: star
      ? [
          'SELECT p.department, sum(f.amount)',
          'FROM fact_sales f',
          'JOIN dim_product p',
          '  USING (product_key)',
          'GROUP BY 1;',
        ]
      : [
          'SELECT d.department, sum(f.amount)',
          'FROM fact_sales f',
          'JOIN dim_product p',
          '  USING (product_key)',
          'JOIN category c',
          '  USING (category_id)',
          'JOIN department d',
          '  USING (dept_id)',
          'GROUP BY 1;',
        ],
    tables: star
      ? [
          table(
            'dim_product',
            ['product', 'category', 'department'],
            [row(['lamp', 'Light', 'Home']), row(['bulb', 'Light', 'Home'])],
          ),
        ]
      : [
          table('dim_product', ['product', 'category_id'], [row(['lamp', 3]), row(['bulb', 3])]),
          table('category', ['category_id', 'name', 'dept_id'], [row([3, 'Light', 1])]),
          table('department', ['dept_id', 'department'], [row([1, 'Home'])]),
        ],
    note: star
      ? 'One join. The words repeat in a small table, which costs little.'
      : 'Three joins for the same answer. Each word is stored once.',
  }
}
