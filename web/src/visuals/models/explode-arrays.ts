// Splitting a string into an array, exploding it into rows and filtering. From the PySpark
// docs: split takes a regular expression; explode makes one row per element and none for a
// NULL or empty array; explode_outer keeps such a row with NULL.
export type Fn = 'explode' | 'explode_outer'

export interface Row {
  order: string
  value: string
}

export interface Step {
  why: string
  rows: Row[]
}

const INPUT = [
  { order: 'o1', tags: 'vip,eu' },
  { order: 'o2', tags: 'eu' },
  { order: 'o3', tags: null as string | null },
]

/** Code line to highlight at each step: start, split, explode, filter. */
export const STEP_LINES = [0, 2, 4, 6]

export function code(fn: Fn): string[] {
  return [
    'tags = (orders.withColumn(',
    '    "tag_list",',
    '    F.split("tags", ","))',
    '  .select("order_id",',
    `    F.${fn}("tag_list")`,
    '      .alias("tag"))',
    '  .filter(F.col("tag").isNull()',
    '    | (F.col("tag") != "vip")))',
  ]
}

export function steps(fn: Fn): Step[] {
  const raw = INPUT.map((r) => ({
    order: r.order,
    value: r.tags === null ? 'NULL' : `"${r.tags}"`,
  }))
  const split = INPUT.map((r) => ({
    order: r.order,
    value: r.tags === null ? 'NULL' : `[${r.tags.split(',').join(', ')}]`,
  }))
  const exploded = INPUT.flatMap((r) =>
    r.tags === null
      ? fn === 'explode_outer'
        ? [{ order: r.order, value: 'NULL' }]
        : []
      : r.tags.split(',').map((t) => ({ order: r.order, value: t })),
  )
  const filtered = exploded.filter((r) => r.value !== 'vip')
  return [
    { why: 'Three orders keep their tags as one string; o3 has none', rows: raw },
    { why: 'split turns each string into an array; NULL stays NULL', rows: split },
    {
      why:
        fn === 'explode'
          ? 'explode makes one row per tag; o3, with a NULL array, makes no row and disappears'
          : 'explode_outer makes one row per tag and keeps o3 as one row with a NULL tag',
      rows: exploded,
    },
    { why: 'The filter removes the vip rows and keeps NULL tags', rows: filtered },
  ]
}

export function outcome(fn: Fn) {
  const all = steps(fn)
  const last = all.at(-1)?.rows ?? []
  const orders = new Set(last.map((r) => r.order))
  return { rows: last.length, ordersLeft: orders.size }
}
