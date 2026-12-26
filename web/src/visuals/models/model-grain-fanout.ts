// The model behind de2-modeling/02-grain-and-facts: a real join over example rows. Sources:
// https://www.postgresql.org/docs/17/queries-table-expressions.html and
// https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/additive-semi-additive-non-additive-fact/
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

export type Query = 'items' | 'both' | 'distinct' | 'preagg'

export interface GrainState {
  query: Query
  /** Order 103 costs as much as order 102. */
  twin: boolean
}

export type GrainEvent = { type: 'both' | 'distinct' | 'preagg' | 'items' | 'twin' }

interface Line {
  order: number
  name: string
  amount: number
}

const line = (order: number, name: string, amount: number): Line => ({ order, name, amount })

export function sources(twin: boolean) {
  return {
    items: [
      line(101, 'lamp', 60),
      line(101, 'mug', 40),
      line(102, 'book', 50),
      ...(twin ? [line(103, 'pan', 50)] : []),
    ],
    payments: [
      line(101, 'card', 70),
      line(101, 'voucher', 30),
      line(102, 'card', 50),
      ...(twin ? [line(103, 'card', 50)] : []),
    ],
  }
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

export const joined = ({ twin }: GrainState) => {
  const { items, payments } = sources(twin)
  return items.flatMap((i) => payments.filter((p) => p.order === i.order).map((p) => ({ i, p })))
}

export const truth = (s: GrainState) => sum(sources(s.twin).items.map((i) => i.amount))

export function total(s: GrainState): number {
  if (s.query === 'items' || s.query === 'preagg') return truth(s)
  const amounts = joined(s).map((r) => r.i.amount)
  return sum(s.query === 'both' ? amounts : [...new Set(amounts)])
}

const result = (s: GrainState) => {
  const state = { ...s }
  const verdict = total(state) === truth(state) ? 'right' : 'wrong'
  return `The sum is ${total(state)}; the true total is ${truth(state)}: ${verdict}.`
}

const base: Machine<GrainState, GrainEvent> = {
  initial: { query: 'items', twin: false },
  intro: 'The query joins orders to their items only. The sum is 150, which is correct.',
  step(s, e) {
    if (e.type === 'twin') {
      if (s.twin) return null
      const next = { ...s, twin: true }
      return { state: next, note: `Order 103 arrives: a pan for 50, paid by card. ${result(next)}` }
    }
    if (e.type === s.query) return null
    const next = { ...s, query: e.type }
    const how = {
      items: 'Only items are joined again, one row per line.',
      both: `Payments are joined too: ${joined(next).length} rows, so lines of order 101 appear twice.`,
      distinct: 'DISTINCT drops repeated amounts, not repeated lines.',
      preagg: 'Each side is summed to one row per order before the join, so nothing is copied.',
    }[e.type]
    return { state: next, note: `${how} ${result(next)}` }
  },
  next(s) {
    if (s.query === 'items') return { type: s.twin ? 'preagg' : 'both' }
    if (s.query === 'both') return { type: 'distinct' }
    if (s.query === 'distinct') return { type: s.twin ? 'preagg' : 'twin' }
    return null
  },
}

export const machine = predictOnce(base, {
  ask: (s, after) => {
    if (s.query !== 'items') return null
    const out = after({ type: 'both' })
    if (!out) return null
    return {
      text: 'payments are joined too. What will SUM(i.amount) be?',
      options: [...new Set([truth(s), total(out), truth(s) * 2].map(String))],
      answer: String(total(out)),
      why: 'Every line of order 101 is paired with both of its payments.',
    }
  },
  decides: (e) => e.type === 'both',
  place: 'query',
})

export function grainTables(s: GrainState): TableData[] {
  const { items, payments } = sources(s.twin)
  if (s.query === 'preagg') {
    const orders = [...new Set(items.map((i) => i.order))]
    const of = (list: Line[], o: number) =>
      sum(list.filter((l) => l.order === o).map((l) => l.amount))
    return [
      table(
        'joined rows: one per order',
        ['order', 'items', 'paid'],
        orders.map((o) => row([o, of(items, o), of(payments, o)], 'new')),
      ),
    ]
  }
  if (s.query === 'items')
    return [
      table(
        'joined rows: one per line',
        ['order', 'item', 'amount'],
        items.map((i) => row([i.order, i.name, i.amount])),
      ),
    ]
  const seenLine = new Set<string>()
  const seenAmount = new Set<number>()
  return [
    table(
      'joined rows: line x payment',
      ['order', 'item', 'amount', 'payment'],
      joined(s).map(({ i, p }) => {
        const key = `${i.order} ${i.name}`
        const copy = seenLine.has(key)
        const dropped = s.query === 'distinct' && seenAmount.has(i.amount)
        seenLine.add(key)
        seenAmount.add(i.amount)
        const cells = [i.order, i.name, i.amount, p.name]
        if (dropped) return row(cells, copy ? 'stale' : 'failed', copy ? 'skipped' : 'lost')
        return row(
          cells,
          copy && s.query === 'both' ? 'failed' : undefined,
          copy && s.query === 'both' ? 'copy' : undefined,
        )
      }),
    ),
  ]
}

export const CODE = {
  items: ['SELECT sum(i.amount)', 'FROM orders o', 'JOIN order_items i', '  USING (order_id);'],
  both: [
    'SELECT sum(i.amount)',
    'FROM orders o',
    'JOIN order_items i',
    '  USING (order_id)',
    'JOIN payments p USING (order_id);',
  ],
  distinct: [
    'SELECT sum(DISTINCT i.amount)',
    'FROM orders o',
    'JOIN order_items i',
    '  USING (order_id)',
    'JOIN payments p USING (order_id);',
  ],
  preagg: [
    'WITH i AS (SELECT order_id,',
    '    sum(amount) AS items',
    '  FROM order_items GROUP BY 1),',
    'p AS (SELECT order_id,',
    '    sum(amount) AS paid',
    '  FROM payments GROUP BY 1)',
    'SELECT sum(items), sum(paid)',
    'FROM i FULL JOIN p',
    '  USING (order_id);',
  ],
} as const

// Small views for the Learn steps.

export type Grain = 'line' | 'order' | 'day'

const LINES = [
  [301, 1, 'May 2', 'lamp', 2, 120],
  [301, 2, 'May 2', 'mug', 1, 40],
  [302, 1, 'May 2', 'lamp', 1, 60],
] as const

export function grain(g: Grain): Case {
  const cols = {
    line: ['order', 'line', 'day', 'product', 'amount'],
    order: ['order', 'day', 'amount'],
    day: ['day', 'product', 'qty', 'amount'],
  }[g]
  const by = (key: (l: (typeof LINES)[number]) => string) => {
    const groups = new Map<string, (typeof LINES)[number][]>()
    for (const l of LINES) groups.set(key(l), [...(groups.get(key(l)) ?? []), l])
    return [...groups.values()]
  }
  const rows =
    g === 'line'
      ? LINES.map((l) => [l[0], l[1], l[2], l[3], l[5]])
      : g === 'order'
        ? by((l) => String(l[0])).map((ls) => [
            ls[0]?.[0] ?? 0,
            ls[0]?.[2] ?? '',
            sum(ls.map((l) => l[5])),
          ])
        : by((l) => l[3]).map((ls) => [
            ls[0]?.[2] ?? '',
            ls[0]?.[3] ?? '',
            sum(ls.map((l) => l[4])),
            sum(ls.map((l) => l[5])),
          ])
  return {
    code: {
      line: ['-- one row per order line', 'PRIMARY KEY (order_id, line_no)'],
      order: ['-- one row per order', 'PRIMARY KEY (order_id)'],
      day: ['-- one row per product and day', 'PRIMARY KEY (day, product_id)'],
    }[g],
    tables: [
      table(
        'fact table',
        cols,
        rows.map((r) => row(r)),
      ),
    ],
    note: {
      line: 'Finest grain: the lines can be added up to either of the other two.',
      order: 'The lines are gone. No query on this table can count the lines of an order.',
      day: 'The orders are gone. You cannot find the average order value.',
    }[g],
  }
}

export type Adding = 'warehouse' | 'day' | 'ratio'

export function additivity(a: Adding): Case {
  if (a === 'ratio')
    return {
      code: ['SELECT avg(margin / amount),', '  sum(margin) / sum(amount)', 'FROM sales;'],
      tables: [
        table('sales', ['amount', 'margin', 'rate'], [row([10, 5, '50%']), row([990, 99, '10%'])]),
        table('result', ['avg of rates', 'rate of sums'], [row(['30%', '10.4%'])]),
      ],
      note: 'The shop kept 104 of 1000, so 10.4%. The average of rates gives a tiny sale equal weight.',
    }
  const stock = [
    ['May 1', 'north', 5],
    ['May 1', 'south', 3],
    ['May 2', 'north', 5],
    ['May 2', 'south', 3],
  ] as const
  const day = a === 'day'
  return {
    code: day
      ? ['SELECT sum(qty) FROM stock;', '-- both days together']
      : ['SELECT day, sum(qty)', 'FROM stock GROUP BY day;'],
    tables: [
      table(
        'stock',
        ['day', 'warehouse', 'qty'],
        stock.map((r) => row(r)),
      ),
      day
        ? table('result', ['sum'], [row([16], 'failed', 'wrong')])
        : table('result', ['day', 'sum'], [row(['May 1', 8]), row(['May 2', 8])]),
    ],
    note: day
      ? 'You own 8 lamps, not 16. Across days, take one day or the average.'
      : 'Adding warehouses of one day is right: these are different lamps.',
  }
}
