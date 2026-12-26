// The model behind de2-modeling/01-normal-forms. Anomalies follow from storing one fact in
// many rows; the constraint errors are PostgreSQL 17's messages. Checked against
// https://www.postgresql.org/docs/17/ddl-constraints.html
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

export interface NormalState {
  split: boolean
  /** One entry per order. `city` is the copy the wide table keeps on that row. */
  orders: readonly { id: number; customer: number; city: string }[]
  customers: readonly { id: number; name: string; city: string }[]
  /** A customer update happened since the last change of shape. */
  moved: boolean
  wrote: number
  changed: readonly number[]
}

export type NormalEvent = { type: 'move' | 'fix' | 'split' | 'delete' | 'add' }

const nameOf = (id: number) => (id === 1 ? 'Ana' : 'Bo')
const cityOf = (orders: NormalState['orders'], id: number) =>
  orders.find((o) => o.id === id)?.city ?? ''

export const cities = (s: NormalState) =>
  s.split
    ? [...new Set(s.customers.filter((c) => c.id === 1).map((c) => c.city))]
    : [...new Set(s.orders.filter((o) => o.customer === 1).map((o) => o.city))]

/** Where the next change sends Ana. */
export const target = (s: NormalState) =>
  (s.split ? s.customers[0]?.city : s.orders.at(1)?.city) === 'Paris' ? 'Nice' : 'Paris'

const base: Machine<NormalState, NormalEvent> = {
  initial: {
    split: false,
    orders: [
      { id: 101, customer: 1, city: 'Lyon' },
      { id: 102, customer: 1, city: 'Lyon' },
      { id: 103, customer: 2, city: 'Porto' },
    ],
    customers: [],
    moved: false,
    wrote: 0,
    changed: [],
  },
  intro: 'One wide table. Each order repeats the customer and the city.',
  step(s, e) {
    const same = { ...s, wrote: 0, changed: [] }
    switch (e.type) {
      case 'move': {
        const city = target(s)
        if (s.split)
          return {
            state: {
              ...s,
              customers: s.customers.map((c) => (c.id === 1 ? { ...c, city } : c)),
              moved: true,
              wrote: 1,
              changed: [1],
            },
            note: `Ana moves to ${city}. One row in customers changes, and every order of Ana now reads ${city}.`,
          }
        const orders = s.orders.map((o) => (o.id === 102 ? { ...o, city } : o))
        const next = { ...s, orders, moved: true, wrote: 1, changed: [102] }
        return {
          state: next,
          note:
            cities(next).length > 1
              ? `The tool updates order 102 only. Ana now lives in ${cities(next).join(' and ')}: an update anomaly.`
              : `Order 102 now reads ${city}, the same as order 101. The copies agree by luck: the tool still wrote one row.`,
        }
      }
      case 'fix': {
        if (s.split || cities(s).length < 2) return null
        const city = cityOf(s.orders, 102)
        const wrong = s.orders.filter((o) => o.customer === 1 && o.city !== city).map((o) => o.id)
        return {
          state: {
            ...s,
            orders: s.orders.map((o) => (o.customer === 1 ? { ...o, city } : o)),
            wrote: wrong.length,
            changed: wrong,
          },
          note: `You update the other copy too. The rows agree again, until the next tool forgets one.`,
        }
      }
      case 'split': {
        if (s.split) return null
        if (cities(s).length > 1)
          return {
            state: same,
            note: 'The split fails: customers would need two rows for customer_id 1, and its primary key refuses. Repair the data first.',
          }
        const ids = [...new Set(s.orders.map((o) => o.customer))]
        return {
          state: {
            ...s,
            split: true,
            customers: ids.map((id) => ({
              id,
              name: nameOf(id),
              city: s.orders.find((o) => o.customer === id)?.city ?? '',
            })),
            moved: false,
            wrote: ids.length,
            changed: ids,
          },
          note: 'The city depends on customer_id, so it moves to a customers table. Orders keep only the id.',
        }
      }
      case 'delete': {
        if (!s.orders.some((o) => o.id === 103)) return null
        return {
          state: { ...s, orders: s.orders.filter((o) => o.id !== 103), wrote: 1, changed: [] },
          note: s.split
            ? "Order 103 is deleted. Bo's row in customers stays."
            : "Order 103 was Bo's only order. Deleting it also deletes Bo and Porto: a delete anomaly.",
        }
      }
      case 'add': {
        if (s.customers.some((c) => c.id === 3)) return null
        if (!s.split)
          return {
            state: same,
            note: 'Cleo has no order yet. The insert fails because order_id, the key, cannot be null: an insert anomaly.',
          }
        return {
          state: {
            ...s,
            customers: [...s.customers, { id: 3, name: 'Cleo', city: 'Ghent' }],
            wrote: 1,
            changed: [3],
          },
          note: 'Cleo is stored before the first order. customers does not need one.',
        }
      }
    }
  },
  next(s) {
    if (!s.split) {
      if (cities(s).length > 1) return { type: 'fix' }
      return { type: s.moved ? 'split' : 'move' }
    }
    if (!s.moved) return { type: 'move' }
    if (s.orders.some((o) => o.id === 103)) return { type: 'delete' }
    return s.customers.some((c) => c.id === 3) ? null : { type: 'add' }
  },
}

export const machine = predictOnce(base, {
  ask: (s, after) => {
    if (s.split || s.moved) return null
    const out = after({ type: 'move' })
    if (!out) return null
    return {
      text: 'a tool updates order 102 only. How many cities will Ana have?',
      options: ['1', '2', '0'],
      answer: String(cities(out).length),
      why: 'Order 101 keeps its own copy of the city.',
    }
  },
  decides: (e) => e.type === 'move',
})

export function normalTables(s: NormalState): TableData[] {
  const state = (id: number) => (s.changed.includes(id) ? ('new' as const) : undefined)
  const split = cities(s).length > 1
  if (!s.split)
    return [
      table(
        'orders_wide',
        ['order_id', 'customer_id', 'name', 'city'],
        s.orders.map((o) =>
          row(
            [o.id, o.customer, nameOf(o.customer), o.city],
            split && o.customer === 1 ? 'failed' : state(o.id),
            split && o.customer === 1 ? 'disagrees' : state(o.id) && 'changed',
          ),
        ),
      ),
    ]
  return [
    table(
      'orders',
      ['order_id', 'customer_id'],
      s.orders.map((o) => row([o.id, o.customer])),
    ),
    table(
      'customers',
      ['customer_id', 'name', 'city'],
      s.customers.map((c) => row([c.id, c.name, c.city], state(c.id), state(c.id) && 'changed')),
    ),
  ]
}

/** `ran`: the move has just happened, so show the city it wrote, not the next one. */
export function normalCode(s: NormalState, ran = false): string[] {
  const city = ran ? (s.split ? s.customers[0]?.city : s.orders.at(1)?.city) : target(s)
  return s.split
    ? [
        'UPDATE customers',
        `  SET city = '${city}'`,
        '  WHERE customer_id = 1;',
        'DELETE FROM orders',
        '  WHERE order_id = 103;',
        'INSERT INTO customers',
        "  VALUES (3, 'Cleo', 'Ghent');",
      ]
    : [
        'UPDATE orders_wide',
        `  SET city = '${city}'`,
        '  WHERE order_id = 102;',
        'DELETE FROM orders_wide',
        '  WHERE order_id = 103;',
        'INSERT INTO orders_wide (name)',
        "  VALUES ('Cleo');",
      ]
}

export const normalLines = (type: string | undefined): number[] =>
  type === 'move' ? [0, 1, 2] : type === 'delete' ? [3, 4] : type === 'add' ? [5, 6] : []

// Small views for the Learn steps.

export type Dependency = 'city' | 'back' | 'order'

const SAMPLE: readonly (readonly [number, number, string])[] = [
  [201, 7, 'Graz'],
  [202, 7, 'Graz'],
  [203, 8, 'Graz'],
  [204, 9, 'Turin'],
]
const COLS = ['order_id', 'customer_id', 'city'] as const

export function dependency(d: Dependency): Case {
  const [a, b] = (d === 'city' ? [1, 2] : d === 'back' ? [2, 1] : [0, 1]) as [0 | 1 | 2, 0 | 1 | 2]
  const seen = new Map<string | number, Set<string | number>>()
  for (const r of SAMPLE) seen.set(r[a], (seen.get(r[a]) ?? new Set()).add(r[b]))
  const bad = [...seen].filter(([, v]) => v.size > 1).map(([k]) => k)
  return {
    code: [
      `SELECT ${COLS[a]}`,
      'FROM orders_wide',
      `GROUP BY ${COLS[a]}`,
      `HAVING count(DISTINCT ${COLS[b]}) > 1;`,
    ],
    tables: [
      table(
        'orders_wide',
        COLS,
        SAMPLE.map((r) =>
          row(
            r,
            bad.includes(r[a]) ? 'failed' : undefined,
            bad.includes(r[a]) ? 'breaks' : undefined,
          ),
        ),
      ),
      table(
        'query result',
        [COLS[a]],
        bad.map((k) => row([k])),
        '0 rows',
      ),
    ],
    note: bad.length
      ? `${COLS[a]} -> ${COLS[b]} is false: one ${COLS[a]} has several values of ${COLS[b]}.`
      : `No row disproves ${COLS[a]} -> ${COLS[b]}. The business rule decides if it always holds.`,
  }
}

export type Form = '1nf' | '2nf' | '3nf'

export function normalForm(f: Form): Case {
  if (f === '1nf')
    return {
      code: [
        '-- before: carts.items text',
        "-- 'lamp x1, mug x2'",
        'CREATE TABLE cart_items (',
        '  cart_id int, sku text,',
        '  qty int,',
        '  PRIMARY KEY (cart_id, sku));',
      ],
      tables: [
        table(
          'carts (before)',
          ['cart_id', 'items'],
          [row([5, 'lamp x1, mug x2'], 'failed', 'a list')],
        ),
        table(
          'cart_items (after)',
          ['cart_id', 'sku', 'qty'],
          [row([5, 'lamp', 1]), row([5, 'mug', 2])],
        ),
      ],
      note: '1NF: one value per cell. You can now sum the quantity of one product in SQL.',
    }
  if (f === '2nf')
    return {
      code: [
        '-- key: (order_id, line_no)',
        '-- order_date needs order_id only',
        'ALTER TABLE order_items',
        '  DROP COLUMN order_date;',
      ],
      tables: [
        table(
          'order_items (before)',
          ['order_id', 'line_no', 'order_date'],
          [row([9, 1, 'May 2'], 'failed', 'repeated'), row([9, 2, 'May 2'], 'failed', 'repeated')],
        ),
        table('orders (after)', ['order_id', 'order_date'], [row([9, 'May 2'])]),
      ],
      note: '2NF: the date depends on part of the key, so it belongs to the orders table.',
    }
  return {
    code: [
      '-- key: product_id',
      '-- category_id -> category_name',
      'ALTER TABLE products',
      '  DROP COLUMN category_name;',
    ],
    tables: [
      table(
        'products (before)',
        ['product_id', 'category_id', 'category_name'],
        [row([1, 3, 'Lamps'], 'failed', 'repeated'), row([2, 3, 'Lamps'], 'failed', 'repeated')],
      ),
      table('categories (after)', ['category_id', 'category_name'], [row([3, 'Lamps'])]),
    ],
    note: '3NF: the name depends on a non-key column, so it moves to its own table.',
  }
}

export interface GuardState {
  orders: readonly (readonly [number, number, number])[]
  error: string | null
}

export type GuardEvent = { type: 'orphan' | 'negative' | 'missing' | 'good' }

export const guard: Machine<GuardState, GuardEvent> = {
  initial: { orders: [[1, 10, 25]], error: null },
  intro: 'Customers 10 and 11 exist. Try to write a row.',
  step(s, e) {
    const refuse = (error: string) => ({ state: { ...s, error }, note: `ERROR: ${error}` })
    if (e.type === 'orphan')
      return refuse(
        'insert or update on table "orders" violates foreign key constraint "orders_customer_id_fkey"',
      )
    if (e.type === 'negative')
      return refuse('new row for relation "orders" violates check constraint "orders_total_check"')
    if (e.type === 'missing')
      return refuse(
        'null value in column "customer_id" of relation "orders" violates not-null constraint',
      )
    const id = s.orders.length + 1
    return {
      state: { orders: [...s.orders, [id, 11, 40]], error: null },
      note: `INSERT 0 1. Order ${id} passes every constraint.`,
    }
  },
  next: () => null,
}

export const guardTables = (s: GuardState): TableData[] => [
  table('customers', ['customer_id', 'name'], [row([10, 'Ana']), row([11, 'Bo'])]),
  table(
    'orders',
    ['order_id', 'customer_id', 'total'],
    s.orders.map((o, i) => row(o, i > 0 && i === s.orders.length - 1 ? 'new' : undefined)),
  ),
]

export const GUARD_CODE = [
  '-- orphan',
  'INSERT INTO orders',
  '  VALUES (2, 99, 40);',
  '-- negative total',
  'INSERT INTO orders',
  '  VALUES (2, 11, -5);',
  '-- no customer',
  'INSERT INTO orders',
  '  VALUES (2, NULL, 40);',
]
