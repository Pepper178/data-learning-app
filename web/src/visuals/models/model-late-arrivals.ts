// The model behind de2-modeling/06-late-data-and-change. Sources:
// https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/late-arriving-dimension/
// .../conformed-dimension/
// https://www.postgresql.org/docs/17/sql-insert.html (ON CONFLICT)
// https://www.postgresql.org/docs/17/sql-altertable.html (ADD COLUMN without a rewrite)
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

export type Item =
  | { kind: 'sale'; id: string; customer: number; day: string; amount: number }
  | { kind: 'new'; customer: number; city: string }
  | { kind: 'move'; customer: number; city: string; day: string }

/** In arrival order. Days are example days in 2026, as "MM-DD". */
export const QUEUE: readonly Item[] = [
  { kind: 'sale', id: 'S1', customer: 42, day: '06-02', amount: 30 },
  { kind: 'sale', id: 'S2', customer: 77, day: '06-05', amount: 20 },
  { kind: 'new', customer: 77, city: 'Ghent' },
  { kind: 'move', customer: 42, city: 'Paris', day: '06-10' },
  { kind: 'sale', id: 'S3', customer: 42, day: '06-08', amount: 50 },
]

export interface Version {
  key: number
  customer: number
  city: string
  from: string
  to: string | null
}

export interface Fact {
  id: string
  key: number
  amount: number
}

export interface LateState {
  keyed: boolean
  done: number
  dim: readonly Version[]
  facts: readonly Fact[]
  rerun: boolean
}

export type LateEvent = { type: 'next' | 'current' | 'rerun' }

export const describe = (i: Item) =>
  i.kind === 'sale'
    ? `sale ${i.id}, customer ${i.customer}, ${i.day}`
    : i.kind === 'new'
      ? `customer ${i.customer}: ${i.city}`
      : `customer ${i.customer} to ${i.city}, ${i.day}`

const versionOn = (dim: readonly Version[], customer: number, day: string) =>
  dim.find((v) => v.customer === customer && day >= v.from && (v.to === null || day < v.to))

export function byCity(s: LateState): [string, number][] {
  const sums = new Map<string, number>()
  for (const f of s.facts) {
    const city = s.dim.find((v) => v.key === f.key)?.city ?? '?'
    sums.set(city, (sums.get(city) ?? 0) + f.amount)
  }
  return [...sums]
}

export const total = (s: LateState) => s.facts.reduce((a, f) => a + f.amount, 0)
/** What the sales processed so far add up to in the source. */
export const source = (s: LateState) =>
  QUEUE.slice(0, s.done).reduce((a, i) => a + (i.kind === 'sale' ? i.amount : 0), 0)

function apply(s: LateState, useCurrent: boolean): { state: LateState; note: string } | null {
  const item = QUEUE[s.done]
  if (!item) return null
  const state = { ...s, done: s.done + 1, rerun: false }
  const nextKey = s.dim.length + 1
  if (item.kind === 'new') {
    return {
      state: {
        ...state,
        dim: s.dim.map((v) => (v.customer === item.customer ? { ...v, city: item.city } : v)),
      },
      note: `Customer ${item.customer} arrives. The inferred row gets the city ${item.city} in place, so sale S2 follows.`,
    }
  }
  if (item.kind === 'move') {
    return {
      state: {
        ...state,
        dim: [
          ...s.dim.map((v) =>
            v.customer === item.customer && v.to === null ? { ...v, to: item.day } : v,
          ),
          { key: nextKey, customer: item.customer, city: item.city, from: item.day, to: null },
        ],
      },
      note: `Customer ${item.customer} moved on ${item.day}: the old row is closed and a new one is added.`,
    }
  }
  const found = useCurrent
    ? s.dim.find((v) => v.customer === item.customer && v.to === null)
    : versionOn(s.dim, item.customer, item.day)
  const inferred = {
    key: nextKey,
    customer: item.customer,
    city: 'Unknown',
    from: '01-01',
    to: null,
  }
  const version = found ?? inferred
  return {
    state: {
      ...state,
      dim: found ? s.dim : [...s.dim, inferred],
      facts: [...s.facts, { id: item.id, key: version.key, amount: item.amount }],
    },
    note: !found
      ? `Customer ${item.customer} is not known yet. An inferred row is added and sale ${item.id} points to it.`
      : useCurrent
        ? `Sale ${item.id} of ${item.day} takes the current row, ${version.city}. On that day the customer lived in ${versionOn(s.dim, item.customer, item.day)?.city}.`
        : `Sale ${item.id} of ${item.day} takes the version valid that day: ${version.city}.`,
  }
}

export function lateMachine(keyed: boolean): Machine<LateState, LateEvent> {
  return {
    initial: {
      keyed,
      done: 0,
      dim: [{ key: 1, customer: 42, city: 'Lyon', from: '01-01', to: null }],
      facts: [],
      rerun: false,
    },
    intro: keyed
      ? 'Five records wait, in the order they arrived. fact_sales has a unique sale_id.'
      : 'Five records wait, in the order they arrived. fact_sales has no unique key.',
    step(s, e) {
      if (e.type === 'next') return apply(s, false)
      if (e.type === 'current') {
        const item = QUEUE[s.done]
        if (item?.kind !== 'sale' || item.day >= '06-10' || s.dim.length < 3) return null
        return apply(s, true)
      }
      if (s.facts.length === 0 || s.rerun) return null
      const facts = s.keyed ? s.facts : [...s.facts, ...s.facts.slice(0, sourceSales(s))]
      return {
        state: { ...s, facts, rerun: true },
        note: s.keyed
          ? 'The sales are loaded again. ON CONFLICT (sale_id) DO NOTHING skips every row.'
          : 'The sales are loaded again. Nothing tells them apart, so each is stored twice.',
      }
    },
    next(s) {
      if (s.done < QUEUE.length) return { type: 'next' }
      return s.rerun ? null : { type: 'rerun' }
    },
  }
}

const sourceSales = (s: LateState) => QUEUE.slice(0, s.done).filter((i) => i.kind === 'sale').length

const predicted = (keyed: boolean) =>
  predictOnce(lateMachine(keyed), {
    ask: (s, after) => {
      const item = QUEUE[s.done]
      if (item?.kind !== 'sale' || item.id !== 'S3' || !after({ type: 'next' })) return null
      return {
        text: 'sale S3 of 06-08 arrives after the move. Which city will it count for?',
        options: ['Paris', 'Lyon', 'Unknown'],
        answer: 'Lyon',
        why: 'The load looks up the version that was valid on the day of the sale.',
      }
    },
    decides: (e) => e.type === 'next',
    place: 'tables',
  })

export const machines = { keyed: predicted(true), plain: predicted(false) }

export function lateTables(s: LateState): TableData[] {
  const seen = new Set<string>()
  return [
    table(
      'arriving, oldest first',
      ['record'],
      QUEUE.map((i, n) =>
        row(
          [describe(i)],
          n === s.done ? 'active' : n < s.done ? 'stale' : undefined,
          n === s.done ? 'next' : n < s.done ? 'loaded' : undefined,
        ),
      ),
    ),
    table(
      'dim_customer',
      ['key', 'id', 'city', 'from', 'to'],
      s.dim.map((v) =>
        row(
          [v.key, v.customer, v.city, v.from, v.to ?? '∞'],
          v.city === 'Unknown' ? 'active' : undefined,
          v.city === 'Unknown' ? 'inferred' : undefined,
        ),
      ),
    ),
    table(
      'fact_sales',
      ['sale_id', 'key', 'amount'],
      s.facts.map((f) => {
        const copy = seen.has(f.id)
        seen.add(f.id)
        return row([f.id, f.key, f.amount], copy ? 'failed' : undefined, copy ? 'copy' : undefined)
      }),
    ),
    table(
      'revenue by city',
      ['city', 'sum'],
      byCity(s).map((r) => row(r)),
    ),
  ]
}

export const CODE = [
  'INSERT INTO fact_sales',
  'SELECT s.sale_id,',
  '  d.customer_key, s.amount',
  'FROM staging s',
  'JOIN dim_customer d',
  '  ON d.customer_id = s.customer_id',
  '  AND s.sold_on >= d.valid_from',
  '  AND s.sold_on < d.valid_to',
]
/** The load as it ran: the broken variant joins the current row instead of the dated one. */
export function code(keyed: boolean, current = false): string[] {
  const join = current ? [...CODE.slice(0, 6), "  AND d.valid_to = 'infinity'"] : CODE
  if (keyed) return [...join, 'ON CONFLICT (sale_id)', '  DO NOTHING;']
  return [...join.slice(0, -1), `${join.at(-1) ?? ''};`]
}

export function lines(type: string | undefined, s: LateState): number[] {
  if (type === 'rerun') return s.keyed ? [0, 8, 9] : [0]
  if (type === 'current') return [4, 5, 6]
  return type === 'next' && QUEUE[s.done - 1]?.kind === 'sale' ? [4, 5, 6, 7] : []
}

// Small views for the Learn steps.

export type Upsert = 'insert' | 'nothing' | 'update'

export function upsert(u: Upsert): Case {
  const second = {
    insert: [
      row(['P1', 90]),
      row(['P2', 15]),
      row(['P1', 95], 'failed', 'copy'),
      row(['P2', 15], 'failed', 'copy'),
    ],
    nothing: [row(['P1', 90], 'failed', 'stale'), row(['P2', 15])],
    update: [row(['P1', 95], 'new', 'corrected'), row(['P2', 15])],
  }[u]
  return {
    code: {
      insert: ['INSERT INTO fact_pay', 'SELECT * FROM file_v2;'],
      nothing: [
        'INSERT INTO fact_pay',
        'SELECT * FROM file_v2',
        'ON CONFLICT (pay_id)',
        '  DO NOTHING;',
      ],
      update: [
        'INSERT INTO fact_pay',
        'SELECT * FROM file_v2',
        'ON CONFLICT (pay_id)',
        '  DO UPDATE SET',
        '  amount = EXCLUDED.amount;',
      ],
    }[u],
    tables: [
      table('file_v2 (resent, fixed)', ['pay_id', 'amount'], [row(['P1', 95]), row(['P2', 15])]),
      table('fact_pay after', ['pay_id', 'amount'], second),
    ],
    note: {
      insert: 'file_v1 was loaded before. A plain insert stores every payment again.',
      nothing: 'No copies, but the correction of P1 from 90 to 95 is lost.',
      update: 'No copies, and the correction arrives. Running it again changes nothing.',
    }[u],
  }
}

export type Dims = 'local' | 'shared'

export function conformed(d: Dims): Case {
  const local = d === 'local'
  return {
    code: ['SELECT * FROM sold', 'FULL JOIN returned', '  USING (category);'],
    tables: [
      table('sold', ['category', 'euros'], [row(['Lamps', 500])]),
      table('returned', ['category', 'items'], [row([local ? 'lighting' : 'Lamps', 4])]),
      table(
        'result',
        ['category', 'euros', 'items'],
        local
          ? [
              row(['Lamps', 500, 'NULL'], 'failed', 'no match'),
              row(['lighting', 'NULL', 4], 'failed', 'no match'),
            ]
          : [row(['Lamps', 500, 4])],
      ),
    ],
    note: local
      ? 'Each team kept its own category list, so the report has two half rows.'
      : 'Both facts use one product dimension, so the rows line up.',
  }
}

export type Change = 'constant' | 'volatile' | 'rename'

export function addColumn(c: Change): Case {
  return {
    code: {
      constant: ['ALTER TABLE orders ADD COLUMN', "  channel text DEFAULT 'web';"],
      volatile: ['ALTER TABLE orders ADD COLUMN', '  ref uuid', '  DEFAULT gen_random_uuid();'],
      rename: ['ALTER TABLE orders', '  RENAME total TO amount;', 'SELECT total FROM orders;'],
    }[c],
    tables: [
      c === 'rename'
        ? table(
            'old report query',
            ['result'],
            [row(['ERROR: column "total" does not exist'], 'failed', 'broken')],
          )
        : table(
            'orders',
            ['order_id', 'total', c === 'constant' ? 'channel' : 'ref'],
            [
              row([1, 40, c === 'constant' ? 'web' : '9f1c…']),
              row([2, 15, c === 'constant' ? 'web' : '07ab…']),
            ],
          ),
    ],
    note: {
      constant:
        'Existing rows read the default. No table rewrite: the value is kept in the catalog.',
      volatile: 'Each row needs its own value, so the whole table is rewritten under a lock.',
      rename: 'The change is instant, and every query that uses the old name now fails.',
    }[c],
  }
}
