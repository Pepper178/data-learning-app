// Data for the small views of the lesson on nested JSON. Checked against
// https://docs.databricks.com/aws/en/semi-structured/json,
// https://docs.databricks.com/aws/en/sql/language-manual/functions/from_json (PERMISSIVE sets a
// field it cannot parse to NULL) and https://docs.databricks.com/aws/en/semi-structured/variant.
// Example orders.

export const RAW_LINES = [
  '{',
  '  "customer": {',
  '    "id": 7,',
  '    "address": {"city": "Hue"}',
  '  },',
  '  "items": [',
  '    {"sku": "A1"},',
  '    {"sku": "B4"}',
  '  ],',
  '  "Total": "30.50"',
  '}',
] as const

/** Each path with the lines it passes and what it returns. */
export const WALKS = {
  'raw:customer.address.city': {
    lines: [1, 3],
    result: 'Hue',
    note: 'Each dot goes one level down. The result is a STRING.',
  },
  'raw:items[1].sku': {
    lines: [5, 7],
    result: 'B4',
    note: 'Positions start at 0, so [1] is the second item.',
  },
  'raw:total::DECIMAL(12,2)': {
    lines: [9],
    result: '30.50',
    note: 'A plain name ignores case, so total finds Total. The cast makes it a DECIMAL.',
  },
  "raw:['total']": {
    lines: [],
    result: 'NULL',
    note: 'A name in brackets must match case exactly. The field is called Total, so nothing is found, and there is no error.',
  },
} as const
export type Walk = keyof typeof WALKS

export type Fit = 'fits' | 'extra' | 'wrong'
export const FITS: Record<
  Fit,
  { label: string; json: string; struct: string; variant: string; note: string }
> = {
  fits: {
    label: 'fits the schema',
    json: '{"id": 7, "city": "Hue"}',
    struct: 'id 7, city Hue',
    variant: 'id 7, city Hue',
    note: 'Both keep everything. The struct also promises that id is a BIGINT in every row.',
  },
  extra: {
    label: 'has a new field',
    json: '{"id": 7, "city": "Hue", "vip": true}',
    struct: 'id 7, city Hue',
    variant: 'id 7, city Hue, vip true',
    note: 'from_json returns only the fields of the schema. vip is lost here without an error. The raw string in bronze still has it.',
  },
  wrong: {
    label: 'has a wrong type',
    json: '{"id": "K7", "city": "Hue"}',
    struct: 'id NULL, city Hue',
    variant: 'id "K7", city Hue',
    note: 'K7 is not a BIGINT, so from_json sets id to NULL. Count the NULLs after parsing, or bad values pass unseen.',
  },
}

export const ORDER_TOTAL = 40
/** One order exploded into its items: the total is repeated on each row. */
export const exploded = (items: number) => ({ rows: items, sum: items * ORDER_TOTAL })

export const PICKS = {
  stream: {
    label: '2 million JSON files a month',
    method: 'Auto Loader',
    first: 'readStream.format("cloudFiles")',
    why: 'It keeps found files in a checkpoint and follows new columns.',
  },
  fresh: {
    label: 'Postgres orders, copied hourly',
    method: 'Lakeflow Connect',
    first: 'a managed PostgreSQL connector',
    why: 'It reads the changes, not the whole table, and Databricks runs it.',
  },
  lookup: {
    label: 'Postgres, two lookups a week',
    method: 'Lakehouse Federation',
    first: 'SELECT ... FROM erp_pg.sales.stock',
    why: 'The query runs where the data lives. Nothing is copied.',
  },
  api: {
    label: 'A ticket tool with only a REST API',
    method: 'REST pull into a volume',
    first: 'requests.get(url), then Auto Loader',
    why: 'No connector covers it. The raw answers stay as files you can load again.',
  },
} as const
export type Pick = keyof typeof PICKS
