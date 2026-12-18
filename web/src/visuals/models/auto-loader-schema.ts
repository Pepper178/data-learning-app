// What Auto Loader does when a file brings a new column. Simplified from the Databricks
// Auto Loader schema docs (cloudFiles.schemaEvolutionMode): addNewColumns, the default when no
// schema is given, stops the stream with an UnknownFieldException after saving the new column to
// the schema location, and the next run picks it up; rescue never changes the schema and puts
// unknown fields in _rescued_data; failOnNewColumns stops the stream until someone changes the
// schema or removes the file; none, the default when you give a schema, ignores the new column.
export type Mode = 'addNewColumns' | 'rescue' | 'failOnNewColumns' | 'none'

export interface Step {
  why: string
  status: 'running' | 'stopped'
  columns: string[]
}

export interface Outcome {
  stream: string
  couponGoesTo: string
  /** Rows from file 2 that reached the table. */
  file2Loaded: boolean
}

const BASE = ['order_id', 'amount']

/** Index of the line that sets the mode, which the code panel marks. */
export const MODE_LINE = 3

export function code(mode: Mode): string[] {
  return [
    'opts = {',
    '  "cloudFiles.format": "json",',
    '  "cloudFiles.schemaLocation": path,',
    '  "cloudFiles.schemaEvolutionMode":',
    `      "${mode}",`,
    '}',
    ...(mode === 'none' ? ['ddl = "order_id BIGINT, amount DOUBLE"'] : []),
    'df = (spark.readStream',
    '  .format("cloudFiles")',
    '  .options(**opts)',
    ...(mode === 'none' ? ['  .schema(ddl)'] : ['  # no schema: inferred']),
    '  .load("/Volumes/main/raw/orders/"))',
  ]
}

export function steps(mode: Mode): Step[] {
  const first: Step = {
    why:
      mode === 'none'
        ? 'File 1 has order_id and amount, which match the schema you gave'
        : 'File 1 has order_id and amount; Auto Loader infers the schema and saves it in the schema location',
    status: 'running',
    columns: mode === 'none' ? BASE : [...BASE, '_rescued_data'],
  }
  if (mode === 'addNewColumns')
    return [
      first,
      {
        why: 'File 2 adds coupon. The stream saves coupon to the schema and stops with UnknownFieldException',
        status: 'stopped',
        columns: first.columns,
      },
      {
        why: 'The job retries the stream; it reads the new schema and loads file 2 with a coupon column. Older rows get NULL',
        status: 'running',
        columns: ['order_id', 'amount', 'coupon', '_rescued_data'],
      },
    ]
  if (mode === 'rescue')
    return [
      first,
      {
        why: 'File 2 adds coupon. The schema stays as it is; coupon values go into _rescued_data as JSON',
        status: 'running',
        columns: first.columns,
      },
      {
        why: 'The stream keeps running. Someone must read _rescued_data to use coupon',
        status: 'running',
        columns: first.columns,
      },
    ]
  if (mode === 'failOnNewColumns')
    return [
      first,
      {
        why: 'File 2 adds coupon. The stream stops and the schema is not changed',
        status: 'stopped',
        columns: first.columns,
      },
      {
        why: 'A retry fails again on the same file, until someone updates the schema or removes the file',
        status: 'stopped',
        columns: first.columns,
      },
    ]
  return [
    first,
    {
      why: 'File 2 adds coupon. The stream ignores it, since you gave the schema, and keeps running',
      status: 'running',
      columns: BASE,
    },
    {
      why: 'Rows from file 2 load without coupon; nothing records that it existed',
      status: 'running',
      columns: BASE,
    },
  ]
}

export function outcome(mode: Mode): Outcome {
  if (mode === 'addNewColumns')
    return { stream: 'stops once, then runs', couponGoesTo: 'a new column', file2Loaded: true }
  if (mode === 'rescue')
    return { stream: 'keeps running', couponGoesTo: '_rescued_data', file2Loaded: true }
  if (mode === 'failOnNewColumns')
    return { stream: 'stays stopped', couponGoesTo: 'not loaded', file2Loaded: false }
  return { stream: 'keeps running', couponGoesTo: 'dropped', file2Loaded: true }
}
