// A 1,000,000-row orders file written by PyArrow, 100,000 rows per row group.
// Compressed column chunk sizes per row group, from the prototype's self-lab files.
export const COLUMNS = ['order_id', 'event_date', 'country', 'amount'] as const
export type Column = (typeof COLUMNS)[number]
export type Order = 'sorted' | 'random'

export const SIZES: Record<Order, Record<Column | 'footer', number>> = {
  sorted: { order_id: 685166, event_date: 340, country: 37807, amount: 245948, footer: 4544 },
  random: { order_id: 613052, event_date: 114250, country: 37807, amount: 246272, footer: 4564 },
}

export const ROW_GROUPS = 10
export const LAST_DAY = 364
const MAGIC_AND_LENGTH = 8
const HEADER_MAGIC = 4

export const captions = (order: Order) => [
  `A ${formatBytes(totalBytes(order))} Parquet file: the magic bytes PAR1, 10 row groups of 4 column chunks each, then the footer.`,
  'Read the last 8 bytes: a 4-byte footer length and the magic word PAR1.',
  'Read the footer (about 4.5 KB): the schema, every chunk’s offset, and min/max for every column chunk.',
  'Compare the filter with each row group’s min/max. Row groups that cannot contain the date are skipped.',
  'In the kept row groups, read only the chunks of the selected columns, plus event_date for the filter.',
  'Decompress and decode those chunks’ pages, then check the filter row by row.',
]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const START = Date.UTC(2025, 0, 1)

export function dayName(day: number): string {
  const d = new Date(START + day * 86_400_000)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

/** event_date min/max of a row group (day of year). Random order: every group spans the year. */
export function dateRange(order: Order, rg: number): [number, number] {
  if (order === 'random') return [0, LAST_DAY]
  return [
    Math.max(0, Math.floor(36.5 * rg - 0.5)),
    Math.min(LAST_DAY, Math.floor(36.5 * (rg + 1) - 0.5)),
  ]
}

export function keeps(order: Order, rg: number, day: number): boolean {
  const [min, max] = dateRange(order, rg)
  return min <= day && day <= max
}

export function neededColumns(selected: ReadonlySet<Column>): Set<Column> {
  return new Set<Column>([...selected, 'event_date'])
}

export function totalBytes(order: Order): number {
  const z = SIZES[order]
  return (
    COLUMNS.reduce((sum, c) => sum + z[c], 0) * ROW_GROUPS +
    z.footer +
    HEADER_MAGIC +
    MAGIC_AND_LENGTH
  )
}

/** Bytes the reader has read after `step` (0–5). */
export function bytesRead(
  order: Order,
  day: number,
  selected: ReadonlySet<Column>,
  step: number,
): number {
  const z = SIZES[order]
  let bytes = 0
  if (step >= 1) bytes += MAGIC_AND_LENGTH
  if (step >= 2) bytes += z.footer
  if (step >= 4) {
    for (let rg = 0; rg < ROW_GROUPS; rg++) {
      if (!keeps(order, rg, day)) continue
      for (const c of neededColumns(selected)) bytes += z[c]
    }
  }
  return bytes
}

export function formatBytes(b: number): string {
  if (b >= 1e6) return `${(b / 1e6).toFixed(2)} MB`
  if (b >= 1e3) return `${(b / 1e3).toFixed(1)} KB`
  return `${b} B`
}
