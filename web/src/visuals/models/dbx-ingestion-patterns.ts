// Three ways to load a folder that gets new files every day, and what each one remembers between
// runs. Checked against
// https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/ (found files are
// kept in the checkpoint), https://docs.databricks.com/aws/en/structured-streaming/triggers
// (availableNow, processingTime) and
// https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/options
// (cloudFiles.includeExistingFiles is true by default, so a new checkpoint takes old files too).
// Example files.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Pattern = 'full' | 'incremental' | 'streaming'
export const LABELS: Record<Pattern, string> = {
  full: 'Full batch reload',
  incremental: 'Incremental batch',
  streaming: 'Streaming',
}
const ARRIVALS = [3, 2, 1] as const

export interface LoadState {
  pattern: Pattern
  day: number
  files: readonly string[]
  /** The files the checkpoint lists. Always empty for the full reload: it has no checkpoint. */
  remembered: readonly string[]
  /** One entry per copy of a file in the table. */
  table: readonly string[]
  /** Files read by the last run; null after any other event. */
  lastRead: readonly string[] | null
  reads: number
  runs: number
}
export type LoadEvent = { type: 'land' } | { type: 'run' } | { type: 'forget' }

export const toRead = (s: LoadState) =>
  s.pattern === 'full' ? s.files : s.files.filter((f) => !s.remembered.includes(f))
export const copies = (s: LoadState, file: string) => s.table.filter((f) => f === file).length
export const doubled = (s: LoadState) => s.table.length - new Set(s.table).size
const count = (n: number) => `${n} file${n === 1 ? '' : 's'}`

function step(s: LoadState, event: LoadEvent) {
  if (event.type === 'land') {
    const n = ARRIVALS[s.day]
    if (n === undefined) return null
    const day = s.day + 1
    const fresh = Array.from({ length: n }, (_, i) => `day${day}-${i + 1}.json`)
    return {
      state: { ...s, day, files: [...s.files, ...fresh], lastRead: null },
      note: `Day ${day}: ${count(n)} ${n === 1 ? 'lands' : 'land'} in the folder.`,
    }
  }
  if (event.type === 'forget') {
    if (s.remembered.length === 0) return null
    return {
      state: { ...s, remembered: [], lastRead: null },
      note: 'Someone deletes the checkpoint folder. The table still has its rows, but the load no longer knows which files they came from.',
    }
  }
  if (s.files.length === 0) return null
  const read = toRead(s)
  const again = read.filter((f) => s.table.includes(f)).length
  const state: LoadState = {
    ...s,
    runs: s.runs + 1,
    reads: s.reads + read.length,
    lastRead: read,
    remembered: s.pattern === 'full' ? [] : s.files,
    table: s.pattern === 'full' ? s.files : [...s.table, ...read],
  }
  if (s.pattern === 'full')
    return {
      state,
      note: `The run reads all ${count(read.length)} and overwrites the table.${again > 0 ? ` ${again} of them were read before. It cannot know that: nothing is kept between runs.` : ''}`,
    }
  const after =
    s.pattern === 'incremental' ? ' Then the compute stops.' : ' The compute keeps running.'
  if (read.length === 0)
    return {
      state,
      note: `Every file is in the checkpoint, so nothing is read.${after}`,
    }
  return {
    state,
    note:
      again > 0
        ? `The checkpoint is new and empty, so all ${count(read.length)} look new. They are added to the table, and ${again} of them were in it already.${after}`
        : `The checkpoint does not list ${count(read.length)}. The load reads only ${read.length === 1 ? 'that one' : 'those'}, adds the rows and updates the checkpoint.${after}`,
  }
}

const machineOf = (pattern: Pattern) =>
  predictOnce<LoadState, LoadEvent>(
    {
      initial: {
        pattern,
        day: 0,
        files: [],
        remembered: [],
        table: [],
        lastRead: null,
        reads: 0,
        runs: 0,
      },
      intro: {
        full: 'A nightly job reads the folder and overwrites the table. Step forward through three days.',
        incremental:
          'A nightly job reads new files and stops. Its checkpoint is empty. Step forward through three days.',
        streaming:
          'A stream looks for new files every minute, all day. Its checkpoint is empty. Step forward through three days.',
      }[pattern],
      step,
      next: (s): LoadEvent | null => {
        const missing = s.files.some((f) => !s.table.includes(f))
        if (missing || (s.pattern !== 'full' && toRead(s).length > 0)) return { type: 'run' }
        return s.day < ARRIVALS.length ? { type: 'land' } : null
      },
    },
    {
      ask: (s, after) => {
        if (s.day !== ARRIVALS.length || s.files.every((f) => s.table.includes(f))) return null
        const next = after({ type: 'run' })
        return {
          text: `1 file is new today, and ${s.files.length} are in the folder. How many does the load read now?`,
          options: [1, 3, 6].map(count),
          answer: count(next?.lastRead?.length ?? 0),
          why:
            s.pattern === 'full'
              ? 'Nothing is kept between runs, so every run starts from zero.'
              : 'The load reads what the checkpoint does not list.',
        }
      },
      decides: (event) => event.type === 'run',
    },
  )

export const MACHINES: Record<Pattern, ReturnType<typeof machineOf>> = {
  full: machineOf('full'),
  incremental: machineOf('incremental'),
  streaming: machineOf('streaming'),
}

export function code(p: Pattern): { lines: string[]; current: number[] } {
  if (p === 'full')
    return {
      lines: [
        '(spark.read.format("json")',
        '  .load(src)',
        '  .write.mode("overwrite")',
        '  .saveAsTable("bronze.orders"))',
      ],
      current: [2],
    }
  return {
    lines: [
      '(spark.readStream',
      '  .format("cloudFiles")',
      '  .option("cloudFiles.format",',
      '    "json")',
      '  .option(',
      '    "cloudFiles.schemaLocation",',
      '    ckpt)',
      '  .load(src)',
      '  .writeStream',
      '  .option("checkpointLocation",',
      '    ckpt)',
      ...(p === 'incremental'
        ? ['  .trigger(availableNow=True)']
        : ['  .trigger(', '    processingTime="1 minute")']),
      '  .toTable("bronze.orders"))',
    ],
    current: [9, 10],
  }
}

/** Learn step 1: files read in one night, 40 new ones a day. */
export const PER_DAY = 40
export const nightly = (day: number) => ({ full: day * PER_DAY, incremental: PER_DAY })

/** Learn step 2: the tables are dropped and created again; which record goes with them? */
export interface MemoryState {
  checkpoint: boolean
  copyRecord: boolean
  autoRows: number
  copyRows: number
}
export type MemoryEvent = { type: 'recreate' } | { type: 'run' }
export const MEMORY: Machine<MemoryState, MemoryEvent> = {
  initial: { checkpoint: true, copyRecord: true, autoRows: 5, copyRows: 5 },
  intro:
    'Both loads have read the same 5 files. Drop and create the two tables, then run both again.',
  step: (s, event) => {
    if (event.type === 'recreate')
      return s.copyRows === 0
        ? null
        : {
            state: { ...s, copyRecord: false, autoRows: 0, copyRows: 0 },
            note: 'Two empty tables. The record of COPY INTO went with its table. The checkpoint is another folder, and it is still there.',
          }
    if (s.copyRecord)
      return { state: s, note: 'Both records list all 5 files, so neither load reads anything.' }
    return {
      state: { ...s, copyRecord: true, copyRows: 5 },
      note: 'COPY INTO loads all 5 files. Auto Loader loads none: its checkpoint says they are done, so its table stays empty. A rebuilt table needs a new checkpoint.',
    }
  },
  next: () => null,
}

/** Learn step 3: compute time a day when one run takes 5 minutes. Example. */
export const TRIGGERS = {
  daily: { label: 'availableNow, once a day', minutes: 5, wait: 'up to a day' },
  hourly: { label: 'availableNow, every hour', minutes: 24 * 5, wait: 'up to an hour' },
  stream: { label: 'processingTime 1 minute', minutes: 24 * 60, wait: 'about a minute' },
} as const
export type TriggerId = keyof typeof TRIGGERS
export const duration = (m: number) => (m < 60 ? `${m} min` : `${m / 60} h`)

/** Learn step 4: the parts of a volume path and what each one needs. Checked against
 *  https://docs.databricks.com/aws/en/volumes/ and .../volumes/volume-files (upload privileges). */
export const PATH_PARTS = [
  { part: '/Volumes', is: 'where all volumes start', needs: '' },
  { part: '/main', is: 'catalog', needs: 'USE CATALOG' },
  { part: '/raw', is: 'schema', needs: 'USE SCHEMA' },
  { part: '/uploads', is: 'volume', needs: 'WRITE VOLUME' },
  { part: '/stores/hanoi.csv', is: 'folder and file, your choice', needs: '' },
] as const
export const GRANTS = ['USE CATALOG', 'USE SCHEMA', 'WRITE VOLUME'] as const
export type Grant = (typeof GRANTS)[number]
export const firstMissing = (granted: ReadonlySet<Grant>) => GRANTS.find((g) => !granted.has(g))
