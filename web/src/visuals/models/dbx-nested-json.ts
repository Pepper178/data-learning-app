// One JSON order kept as a string, parsed into a struct, or stored as VARIANT, and what each
// form lets a query do. Checked against
// https://docs.databricks.com/aws/en/semi-structured/json (paths on strings, [*], casts),
// https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-json-path-expression (names are
// case insensitive on strings and case sensitive on VARIANT; no [*] on VARIANT),
// https://docs.databricks.com/aws/en/semi-structured/variant and
// https://docs.databricks.com/aws/en/sql/language-manual/functions/explode (no row for an empty
// or NULL array; explode_outer and variant_explode_outer keep one).
import { predictOnce } from './predict-once'

export interface Order {
  id: number
  json: Readonly<Record<string, unknown>>
}
const ORDERS: readonly [Order, Order] = [
  {
    id: 1,
    json: {
      customer: { id: 7, city: 'Hue' },
      items: [
        { sku: 'A1', qty: 2 },
        { sku: 'B4', qty: 1 },
      ],
    },
  },
  { id: 2, json: { customer: { id: 8, city: 'Da Nang' }, items: [] } },
]
/** Arrives later, with a field the struct schema does not name. */
const LATE: Order = {
  id: 3,
  json: {
    customer: { id: 9, city: 'Hanoi' },
    items: [
      { sku: 'A1', qty: 5 },
      { sku: 'C2', qty: 1 },
    ],
    coupon: 'TET',
  },
}

export type Form = 'string' | 'struct' | 'variant'
export const PATHS = [
  'customer.city',
  'Customer.City',
  'items[0].sku',
  'items[*].sku',
  'coupon',
] as const
export type Path = (typeof PATHS)[number]

export interface NestedState {
  form: Form
  orders: readonly Order[]
  read: Path | null
  /** The generator that made the lines, or null. */
  lines: 'explode' | 'explode_outer' | null
}
export type NestedEvent =
  | { type: 'parse'; form: Form }
  | { type: 'read'; path: Path }
  | { type: 'explode'; outer: boolean }
  | { type: 'arrive' }

export const opened = (s: NestedState): Order => (s.orders.at(-1) === LATE ? LATE : ORDERS[0])
export const raw = (o: Order) => JSON.stringify(o.json)

/** The struct schema: the fields it does not name are gone after from_json. */
const SCHEMA: Record<string, string> = {
  'customer.id': 'BIGINT',
  'customer.city': 'STRING',
  sku: 'STRING',
  qty: 'INT',
}

export interface Leaf {
  path: string
  type: string
  value: string
}
/** Every single value inside an order, with its path and its type in this form. */
export function leaves(o: Order, form: Form): Leaf[] {
  const out: Leaf[] = []
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`))
    else if (value !== null && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k)
    else {
      const known = SCHEMA[path] ?? SCHEMA[path.split('.').at(-1) ?? '']
      const type = form === 'struct' ? known : typeof value === 'number' ? 'BIGINT' : 'STRING'
      if (type) out.push({ path, type, value: String(value) })
    }
  }
  walk(o.json, '')
  return out
}

export type ReadResult = { value: string; type: string } | { value: null } | { error: string }

export function evaluate(o: Order, form: Form, path: Path): ReadResult {
  if (path === 'items[*].sku') {
    if (form !== 'string')
      return { error: `[*] does not work on ${form === 'struct' ? 'an ARRAY column' : 'VARIANT'}` }
    const skus = leaves(o, 'variant').filter((l) => /^items\[\d+\]\.sku$/.test(l.path))
    return { value: JSON.stringify(skus.map((l) => l.value)), type: 'STRING' }
  }
  if (form === 'struct' && path === 'coupon')
    return { error: 'no field coupon: the schema does not name it' }
  const same = (a: string, b: string) =>
    form === 'variant' ? a === b : a.toLowerCase() === b.toLowerCase()
  const leaf = leaves(o, form).find((l) => same(l.path, path))
  if (!leaf) return { value: null }
  return {
    value: leaf.value,
    type: form === 'variant' ? 'VARIANT' : form === 'string' ? 'STRING' : leaf.type,
  }
}

export interface Line {
  order: number
  item: string | null
}
export function linesOf(s: NestedState): Line[] {
  if (s.lines === null || s.form === 'string') return []
  return s.orders.flatMap((o): Line[] => {
    const skus = leaves(o, 'variant').filter((l) => l.path.endsWith('.sku'))
    if (skus.length === 0) return s.lines === 'explode_outer' ? [{ order: o.id, item: null }] : []
    return skus.map((l) => ({ order: o.id, item: l.value }))
  })
}

const COLUMN: Record<Form, string> = { string: 'raw:', struct: 'o.', variant: 'v:' }
export const expression = (form: Form, path: Path) => COLUMN[form] + path

const PARSED: Record<Form, (o: Order) => string> = {
  string: () => 'Back to the raw text: one STRING column. Nothing inside it is a column.',
  struct: (o) =>
    `from_json opens the string with a schema. Every value now has a path and a fixed type.${'coupon' in o.json ? ' coupon is not in the schema, so it is gone, without an error.' : ''}`,
  variant: () =>
    'parse_json keeps every field that is in the text, each with its own type. No schema is needed.',
}

function step(s: NestedState, event: NestedEvent) {
  switch (event.type) {
    case 'parse':
      if (event.form === s.form) return null
      return {
        state: { ...s, form: event.form, read: null, lines: null },
        note: PARSED[event.form](opened(s)),
      }
    case 'read': {
      if (event.path === 'coupon' && opened(s) !== LATE) return null
      const r = evaluate(opened(s), s.form, event.path)
      const e = expression(s.form, event.path)
      return {
        state: { ...s, read: event.path, lines: null },
        note:
          'error' in r
            ? `${e} fails: ${r.error}.`
            : r.value === null
              ? `${e} returns NULL and no error: names in a VARIANT path must match case exactly, and the field is called customer.city.`
              : s.form === 'string'
                ? `${e} walks through the text on every read and returns a STRING. Add ::TYPE to get another type.`
                : `${e} goes straight to the value.`,
      }
    }
    case 'explode': {
      const fn = event.outer ? 'explode_outer' : 'explode'
      if (s.lines === fn) return null
      const after = { ...s, read: null, lines: fn } as const
      if (s.form === 'string')
        return {
          state: after,
          note: 'This fails: a STRING has no elements. Parse it first, then the array inside can become rows.',
        }
      const rows = linesOf(after)
      const lost = s.orders.filter((o) => !rows.some((r) => r.order === o.id))
      return {
        state: after,
        note:
          `${s.orders.length} orders become ${rows.length} rows, one per item.` +
          (lost.length > 0
            ? ` Order ${lost.map((o) => o.id).join(', ')} has an empty array, so it makes no row and disappears.`
            : ' Order 2 has an empty array and stays as one row with NULL.'),
      }
    }
    case 'arrive':
      if (s.orders.includes(LATE)) return null
      return {
        state: { ...s, orders: [...s.orders, LATE], read: null, lines: null },
        note: 'Order 3 arrives with a new field, coupon. Bronze keeps the whole text. Can your query reach the new field?',
      }
  }
}

export const MACHINE = predictOnce<NestedState, NestedEvent>(
  {
    initial: { form: 'string', orders: ORDERS, read: null, lines: null },
    intro:
      'Bronze keeps each order as one JSON string. Step forward to read inside it, open it up, and turn its items into rows.',
    step,
    next: (s): NestedEvent | null => {
      if (s.orders.includes(LATE)) {
        if (s.form === 'string') return { type: 'parse', form: 'struct' }
        if (s.read !== 'coupon') return { type: 'read', path: 'coupon' }
        return s.form === 'struct' ? { type: 'parse', form: 'variant' } : null
      }
      if (s.lines === 'explode_outer') return { type: 'arrive' }
      if (s.lines === 'explode' && s.form !== 'string') return { type: 'explode', outer: true }
      if (s.read === null) return { type: 'read', path: 'customer.city' }
      return s.form === 'string'
        ? { type: 'parse', form: 'struct' }
        : { type: 'explode', outer: false }
    },
  },
  {
    ask: (s, after) => {
      if (s.form === 'string' || s.read === null) return null
      const exploded = after({ type: 'explode', outer: false })
      if (!exploded) return null
      const n = linesOf(exploded).length
      const say = (x: number) => `${x} rows`
      return {
        text: `there are ${s.orders.length} orders, and order 2 has no items. How many rows does explode(items) give?`,
        options: [...new Set([s.orders.length, n, n + 1])].sort((a, b) => a - b).map(say),
        answer: say(n),
        why: 'explode makes one row per element, and an empty array has none.',
      }
    },
    decides: (event) => event.type === 'explode' && !event.outer,
  },
)

export function code(s: NestedState): string[] {
  const from = {
    string: ['FROM orders_raw;'],
    struct: ['FROM (SELECT', '  from_json(raw, schema) AS o', '  FROM orders_raw);'],
    variant: ['FROM (SELECT', '  parse_json(raw) AS v', '  FROM orders_raw);'],
  }[s.form]
  if (s.lines === null)
    return [
      `SELECT ${s.read ? expression(s.form, s.read) : { string: 'raw', struct: 'o', variant: 'v' }[s.form]}`,
      ...from,
    ]
  const outer = s.lines === 'explode_outer' ? '_outer' : ''
  if (s.form === 'string') return ['SELECT *', 'FROM orders_raw,', `LATERAL explode${outer}(raw);`]
  return s.form === 'struct'
    ? [
        '-- orders: id and struct o',
        'SELECT id, item.sku',
        'FROM orders,',
        `LATERAL explode${outer}(o.items)`,
        '  AS t(item);',
      ]
    : [
        '-- orders: id and VARIANT v',
        'SELECT id, value:sku',
        'FROM orders,',
        `LATERAL variant_explode${outer}(`,
        '  v:items);',
      ]
}
