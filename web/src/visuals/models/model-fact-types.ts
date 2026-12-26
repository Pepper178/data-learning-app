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
        // The job reads the inventory of now, which may have moved on since the first run.
        return {
          state: {
            ...s,
            snapshots: [...s.snapshots, { day: last.day, stock: s.stock }],
            retried: true,
          },
          note:
            s.stock === last.stock
              ? `The job for ${d(last.day)} runs again. With no key, a second row is added and the sum for that day doubles.`
              : `The job for ${d(last.day)} runs again. With no key, a second row is added, and it holds the ${s.stock} lamps of now, not the ${last.stock} of that evening.`,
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
  '-- a new order also gets its row',
  'INSERT INTO fact_order_pipeline',
  '  ...;',
  '-- a payment or shipment fills it',
  'UPDATE fact_order_pipeline',
  '  SET paid_at = ...  -- or ship',
  '-- end of day',
  'INSERT INTO fact_inventory_daily',
  "  SELECT :'day', product_id,",
  '    qty_on_hand FROM inventory;',
  '-- promotion',
  'INSERT INTO fact_promotion ...;',
]

export const lines = (type: string | undefined): number[] =>
  type === 'place'
    ? [1, 3, 4]
    : type === 'pay' || type === 'ship'
      ? [1, 6, 7]
      : type === 'close' || type === 'retry'
        ? [9, 10, 11]
        : type === 'promote'
          ? [13]
          : []

// Small views for the Learn steps.

export type StockSource = 'moves' | 'snapshot'

export function snapshotGap(src: StockSource): Case {
  const moves = src === 'moves'
  return {
    code: moves
      ? [
          'SELECT sum(qty_change)',
          'FROM fact_stock_moves',
          "WHERE moved_at < '2026-05-04';",
          '-- all rows up to May 3',
        ]
      : ['SELECT qty_on_hand', 'FROM fact_inventory_daily', "WHERE day = '2026-05-03';"],
    tables: [
      moves
        ? table(
            'fact_stock_moves',
            ['moved_at', 'qty_change'],
            [
              row(['May 1', '+20'], 'active', 'read'),
              row(['May 2', '-4'], 'active', 'read'),
              row(['May 3', '-1'], 'active', 'read'),
            ],
          )
        : table(
            'fact_inventory_daily',
            ['day', 'qty_on_hand'],
            [row(['May 1', 20]), row(['May 2', 16]), row(['May 3', 15], 'active', 'read')],
          ),
      table('result', [moves ? 'sum' : 'qty_on_hand'], [row([15])]),
    ],
    note: moves
      ? 'The level has to be added up from the first movement on.'
      : 'The level was stored that evening, so one row holds the answer.',
  }
}

export type Lag = 'pay' | 'ship'

export function lag(k: Lag): Case {
  const pay = k === 'pay'
  return {
    code: pay
      ? ['SELECT', '  round(avg(paid - placed), 1)', 'FROM pipeline;']
      : ['SELECT', '  round(avg(shipped - paid), 1)', 'FROM pipeline;'],
    tables: [
      table(
        'pipeline',
        ['order', 'placed', 'paid', 'shipped'],
        [
          row([201, 'May 1', 'May 1', 'May 2']),
          row([202, 'May 2', 'May 2', 'May 5']),
          row([203, 'May 3', 'May 6', 'May 8']),
        ],
      ),
      table('result', ['days'], [row([pay ? '1.0' : '2.0'])]),
    ],
    note: pay
      ? 'The lags are 0, 0 and 3 days. Both dates sit on one row, so no join is needed.'
      : 'The lags are 1, 3 and 2 days. Any two milestones can be subtracted the same way.',
  }
}

export type Coverage = 'day' | 'courier'

export function factless(c: Coverage): Case {
  return {
    code: [`SELECT ${c}, count(*) AS shifts`, 'FROM fact_courier_shift', `GROUP BY ${c};`],
    tables: [
      table(
        'fact_courier_shift',
        ['day', 'courier'],
        [row(['May 1', 'Ada']), row(['May 1', 'Max']), row(['May 2', 'Ada'])],
      ),
      table(
        'result',
        [c, 'shifts'],
        c === 'day' ? [row(['May 1', 2]), row(['May 2', 1])] : [row(['Ada', 2]), row(['Max', 1])],
      ),
    ],
    note: 'The table holds keys and no number. Counting its rows is the measure.',
  }
}
