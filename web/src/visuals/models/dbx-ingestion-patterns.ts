// Three ways to load files that land in a folder every day. Simplified from the Databricks
// ingestion docs: a full batch reload rereads every file each run; an incremental batch (Auto
// Loader with an availableNow trigger, or COPY INTO) remembers which files it loaded and reads
// only new ones, then stops; a continuous stream also reads only new files but keeps compute
// running so new data lands within seconds to minutes.
export type Pattern = 'full' | 'incremental' | 'streaming'

export interface Day {
  day: number
  /** Files that arrived that day. */
  arrived: number
  /** Files on the folder at the end of the day. */
  total: number
  /** Files this pattern reads that day. */
  read: number
  why: string
}

export interface Outcome {
  filesRead: number
  freshness: string
  compute: string
}

const ARRIVALS = [3, 2, 1]

export const LABELS: Record<Pattern, string> = {
  full: 'Full batch reload',
  incremental: 'Incremental batch',
  streaming: 'Continuous stream',
}

export function code(p: Pattern): string[] {
  if (p === 'full')
    return [
      'df = spark.read.format("json")',
      '    .load("/Volumes/main/raw/orders/")',
      'df.write.mode("overwrite")',
      '    .saveAsTable("main.bronze.orders")',
    ]
  const trigger =
    p === 'incremental'
      ? '    .trigger(availableNow=True)'
      : '    .trigger(processingTime="1 minute")'
  return [
    'df = spark.readStream.format("cloudFiles")',
    '    .option("cloudFiles.format", "json")',
    '    .option("cloudFiles.schemaLocation", ckpt)',
    '    .load("/Volumes/main/raw/orders/")',
    'df.writeStream.option("checkpointLocation", ckpt)',
    trigger,
    '    .toTable("main.bronze.orders")',
  ]
}

export function days(p: Pattern): Day[] {
  let total = 0
  return ARRIVALS.map((arrived, i) => {
    total += arrived
    const read = p === 'full' ? total : arrived
    const why =
      p === 'full'
        ? `Day ${i + 1}: ${arrived} new file${arrived === 1 ? '' : 's'}; the reload reads all ${total} and overwrites the table`
        : p === 'incremental'
          ? `Day ${i + 1}: the nightly run reads only the ${arrived} new file${arrived === 1 ? '' : 's'}, which the checkpoint has not seen, then stops`
          : `Day ${i + 1}: the stream picks up ${arrived === 1 ? 'the new file' : `each of the ${arrived} new files`} within a minute of arrival and keeps running`
    return { day: i + 1, arrived, total, read, why }
  })
}

export function outcome(p: Pattern): Outcome {
  const filesRead = days(p).reduce((n, d) => n + d.read, 0)
  if (p === 'streaming') return { filesRead, freshness: 'about a minute', compute: 'runs all day' }
  return { filesRead, freshness: 'once a day', compute: 'only during the run' }
}
