// `orders`: 2 TB of Parquet, partitioned by order_date into 730 daily folders (about
// 2.74 GB each), 12 columns. Which filter form reaches the scan decides the bytes read.
// Sizes are an example.
export type Filter = 'partition' | 'column' | 'udf'

export const DAYS = 730
export const DAY_GB = 2_000 / DAYS
/** Share of the bytes in `order_id` and `total`, the two columns of the narrow select. */
export const NARROW_SHARE = 0.15

export const FILTER_CODE: Record<Filter, string> = {
  partition: 'F.col("order_date") == "2026-12-01"',
  column: 'F.col("country") == "VN"',
  udf: 'is_day_udf(F.col("order_date"))',
}

export interface ScanInfo {
  partitionFilters: string
  pushedFilters: string
  readSchema: string
  partitionsRead: number
  gbRead: number
  pythonNode: boolean
}

export function scan(filter: Filter, narrow: boolean): ScanInfo {
  const schema = narrow ? 'order_id, total' : 'all 12 columns'
  const share = narrow ? NARROW_SHARE : 1
  const extra = filter === 'column' ? ', country' : ''
  if (filter === 'partition')
    return {
      partitionFilters: 'isnotnull(order_date), (order_date = 2026-12-01)',
      pushedFilters: '[]',
      readSchema: schema,
      partitionsRead: 1,
      gbRead: DAY_GB * share,
      pythonNode: false,
    }
  if (filter === 'column')
    return {
      partitionFilters: '[]',
      pushedFilters: 'IsNotNull(country), EqualTo(country,VN)',
      readSchema: schema + extra,
      partitionsRead: DAYS,
      // country adds about 2 % of the bytes; footers decide which row groups are skipped.
      gbRead: 2_000 * (narrow ? NARROW_SHARE + 0.02 : 1),
      pythonNode: false,
    }
  return {
    partitionFilters: '[]',
    pushedFilters: '[]',
    readSchema: schema,
    partitionsRead: DAYS,
    gbRead: 2_000 * share,
    pythonNode: true,
  }
}

export function formatGb(gb: number): string {
  return gb >= 1_000
    ? `${(gb / 1_000).toFixed(1)} TB`
    : gb >= 10
      ? `${Math.round(gb)} GB`
      : `${gb.toFixed(2)} GB`
}

export function note(filter: Filter): string {
  if (filter === 'partition')
    return 'A filter on the partition column becomes a PartitionFilter: Spark lists only one folder of 730.'
  if (filter === 'column')
    return 'A filter on a data column is pushed to the Parquet reader. Every file is opened; row groups are skipped only where their min/max statistics rule VN out, so the bytes shown are the worst case.'
  return 'Spark cannot look inside a Python UDF, so nothing is pushed down. Every folder is read, and every row goes to a Python worker in Arrow batches (row by row as BatchEvalPython when PyArrow is missing).'
}
