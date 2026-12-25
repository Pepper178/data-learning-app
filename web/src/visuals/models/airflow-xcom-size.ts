// What an hourly extract task returns, and what that puts into the metadata database
// through the default XCom backend. Sizes are an example:
// 4 million rows of about 50 bytes. The xcom value is a JSONB column on Postgres, and one JSONB
// string cannot pass 268,435,455 bytes (tested on Postgres 17), so a bigger value is an error.
export type Return = 'path' | 'count' | 'ids' | 'rows'

export const CODE: Record<Return, string> = {
  path: 'return "s3://lake/raw/clickstream/2026-12-05T10/"',
  count: 'return 4_000_000',
  ids: 'return changed_merchant_ids  # about 300 ids',
  rows: 'return df  # 4,000,000 clickstream rows',
}

/** Bytes stored per run. */
export const BYTES: Record<Return, number> = {
  path: 48,
  count: 8,
  ids: 2_400,
  rows: 200_000_000,
}

export const RUNS_PER_DAY = 24

export function formatBytes(b: number): string {
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`
  if (b >= 1e3) return `${(b / 1e3).toFixed(1)} kB`
  return `${b} B`
}

export function note(r: Return): string {
  if (r === 'rows')
    return 'The rows go into the metadata database every hour: about 4.8 GB a day. Scheduler loops and the UI slow down. On Postgres, a value above about 256 MB is refused and the task fails. Write the rows to storage and return the path.'
  if (r === 'ids')
    return 'A few kB per run is a fine XCom: small, and the next task needs exactly this list.'
  return 'A few bytes per run: this is what XCom is for.'
}
