// The model behind de2-modeling/05-fact-table-types. Sources:
// https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/accumulating-snapshot-fact-table/
// .../factless-fact-table/ and https://www.postgresql.org/docs/17/functions-aggregate.html
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

const START_STOCK = 10
const QTY = 2

export interface Order {
  id: number
  placed: number
  paid: number | null
  shipped: number | null
}

export interface FactState {
  day: number
  events: readonly { day: number; order: number; event: string }[]
  orders: readonly Order[]
  stock: number
  snapshots: readonly { day: number; stock: number }[]
  promos: readonly number[]
  /** The end-of-day job ran for the day before and can be run again. */
  retried: boolean
}

export type FactEvent = { type: 'place' | 'pay' | 'ship' | 'close' | 'promote' | 'retry' }

const d = (day: number) => `May ${day}`

const base: Machine<FactState, FactEvent> = {
  initial: {
    day: 1,
    events: [],
    orders: [],
    stock: START_STOCK,
    snapshots: [],
    promos: [],
    retried: false,
  },
  intro: 'May 1. The warehouse holds 10 lamps. Nothing has happened yet.',
  step(s, e) {
    const log = (order: number, event: string) => [...s.events, { day: s.day, order, event }]
    switch (e.type) {
      case 'place': {
        if (s.orders.length === 2) return null
        const id = 101 + s.orders.length
        return {
          state: {
            ...s,
            events: log(id, 'placed'),
            orders: [...s.orders, { id, placed: s.day, paid: null, shipped: null }],
          },
          note: `Order ${id} is placed. The event table and the order pipeline each gain a row.`,
        }
      }
      case 'pay': {
        const o = s.orders.find((x) => x.paid === null)
        if (!o) return null
        return {
          state: {
            ...s,
            events: log(o.id, 'paid'),
            orders: s.orders.map((x) => (x === o ? { ...x, paid: s.day } : x)),
          },
          note: `Order ${o.id} is paid. A new event row, and its pipeline row is updated.`,
        }
      }
      case 'ship': {
        const o = s.orders.find((x) => x.paid !== null && x.shipped === null)
        if (!o) return null
        return {
          state: {
            ...s,
            events: log(o.id, 'shipped'),
            orders: s.orders.map((x) => (x === o ? { ...x, shipped: s.day } : x)),
            stock: s.stock - QTY,
          },
          note: `Order ${o.id} ships ${QTY} lamps. The same pipeline row gets its shipped date.`,
        }
      }
      case 'close': {
        if (s.day === 3) return null
        return {
          state: {
            ...s,
            day: s.day + 1,
            snapshots: [...s.snapshots, { day: s.day, stock: s.stock }],
            retried: false,
          },
          note: `The end-of-day job stores ${s.stock} lamps for ${d(s.day)}, whether or not anything moved.`,
        }
      }
      case 'promote': {
        if (s.promos.includes(s.day)) return null
        return {
          state: { ...s, promos: [...s.promos, s.day] },
          note: `The lamp is promoted on ${d(s.day)}. A row of keys only: no number to add.`,
        }
      }
      case 'retry': {
        const last = s.snapshots.at(-1)
        if (!last || s.retried) return null
        return {
          state: { ...s, snapshots: [...s.snapshots, last], retried: true },
          note: `The job for ${d(last.day)} runs again. With no key, a second row is added and the sum for that day doubles.`,
        }
      }
    }
  },
  next(s) {
    const o = s.orders[0]
    if (s.promos.length === 0) return { type: 'promote' }
    if (!o) return { type: 'place' }
    if (o.paid === null) return { type: 'pay' }
    if (o.shipped === null) return { type: s.snapshots.length === 0 ? 'close' : 'ship' }
    return s.snapshots.length < 2 ? { type: 'close' } : null
  },
}

export const machine = predictOnce(base, {
  ask: (s, after) => {
    const o = s.orders[0]
    if (!o || o.paid === null || o.shipped !== null || !after({ type: 'ship' })) return null
    return {
      text: 'order 101 ships next. How many rows will it then have in the order pipeline?',
      options: ['1', '2', '3'],
      answer: '1',
      why: 'An accumulating snapshot updates the one row of the order.',
    }
  },
  decides: (e) => e.type === 'ship',
  place: 'tables',
})

export function factTables(s: FactState): TableData[] {
  const last = s.events.at(-1)
  return [
    table(
      'transaction: events',
      ['day', 'order', 'event'],
      s.events.map((e) => row([d(e.day), e.order, e.event], e === last ? 'new' : undefined)),
    ),
    table(
      'accumulating: orders',
      ['order', 'placed', 'paid', 'shipped'],
      s.orders.map((o) =>
        row(
          [
            o.id,
            d(o.placed),
            o.paid === null ? 'NULL' : d(o.paid),
            o.shipped === null ? 'NULL' : d(o.shipped),
          ],
          last?.order === o.id ? 'active' : undefined,
        ),
      ),
    ),
    table(
      'periodic: stock',
      ['day', 'on hand'],
      s.snapshots.map((x, i) => {
        const copy = s.snapshots.findIndex((y) => y.day === x.day) < i
        return row([d(x.day), x.stock], copy ? 'failed' : undefined, copy ? 'copy' : undefined)
      }),
    ),
    table(
      'factless: promotions',
      ['day', 'product'],
      s.promos.map((day) => row([d(day), 'lamp'])),
    ),
  ]
}

export const CODE = [
  '-- order, payment, shipment',
  'INSERT INTO fact_events ...;',
  'UPDATE fact_order_pipeline',
  '  SET paid_at = ...  -- or ship',
  '-- end of day',
  'INSERT INTO fact_stock_daily',
  '  SELECT day, product_id, qty',
  '  FROM inventory;',
  '-- promotion',
  'INSERT INTO fact_promotion ...;',
]

export const lines = (type: string | undefined): number[] =>
  type === 'place'
    ? [1]
    : type === 'pay' || type === 'ship'
      ? [1, 2, 3]
      : type === 'close' || type === 'retry'
        ? [5, 6, 7]
        : type === 'promote'
          ? [9]
          : []

// Small views for the Learn steps.

export type StockSource = 'moves' | 'snapshot'

export function snapshotGap(src: StockSource): Case {
  const moves = src === 'moves'
  return {
    code: moves
      ? ['SELECT qty_change', 'FROM fact_stock_moves', "WHERE day = 'May 3';"]
      : ['SELECT qty_on_hand', 'FROM fact_inventory_daily', "WHERE day = 'May 3';"],
    tables: [
      moves
        ? table(
            'fact_stock_moves',
            ['day', 'change'],
            [row(['May 1', '+20']), row(['May 2', '-4']), row(['May 4', '-1'])],
          )
        : table(
            'fact_inventory_daily',
            ['day', 'on hand'],
            [
              row(['May 1', 20]),
              row(['May 2', 16]),
              row(['May 3', 16], 'active', 'asked'),
              row(['May 4', 15]),
            ],
          ),
      moves ? table('result', ['change'], [], '0 rows') : table('result', ['on hand'], [row([16])]),
    ],
    note: moves
      ? 'No movement, no row. The stock on May 3 needs a sum of all earlier rows.'
      : 'The level is written every day, so the answer is one row.',
  }
}

export type Lag = 'avg' | 'open'

export function lag(k: Lag): Case {
  const rows = table(
    'pipeline on May 9',
    ['order', 'paid', 'shipped'],
    [
      row([201, 'May 1', 'May 2']),
      row([202, 'May 2', 'May 5']),
      row(
        [203, 'May 3', 'NULL'],
        k === 'open' ? 'active' : 'stale',
        k === 'open' ? 'open' : 'skipped',
      ),
    ],
  )
  return k === 'avg'
    ? {
        code: ['SELECT avg(shipped - paid)', 'FROM pipeline;'],
        tables: [rows, table('result', ['days'], [row([2])])],
        note: 'The average of 1 and 3 days. Order 203, waiting 6 days, is not in it.',
      }
    : {
        code: [
          "SELECT order_id, date '2026-05-09'",
          '  - paid AS days FROM pipeline',
          'WHERE shipped IS NULL;',
        ],
        tables: [rows, table('result', ['order', 'days'], [row([203, 6], 'failed', 'stuck')])],
        note: 'Ask for the open ones too: they are where the problem is.',
      }
}

export type Coverage = 'sales' | 'factless'

export function factless(c: Coverage): Case {
  const sales = c === 'sales'
  return {
    code: sales
      ? ['SELECT product FROM fact_sales;', '-- only what sold']
      : ['SELECT product FROM fact_promotion', 'EXCEPT', 'SELECT product FROM fact_sales;'],
    tables: [
      table('fact_promotion', ['product'], [row(['lamp']), row(['pan']), row(['rug'])]),
      table('fact_sales', ['product', 'amount'], [row(['lamp', 60])]),
      sales
        ? table('result', ['product'], [row(['lamp'])])
        : table(
            'result',
            ['product'],
            [row(['pan'], 'failed', 'no sale'), row(['rug'], 'failed', 'no sale')],
          ),
    ],
    note: sales ? 'The pan and the rug appear nowhere.' : 'What was promoted minus what sold.',
  }
}
