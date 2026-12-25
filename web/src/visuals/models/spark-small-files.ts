// A partitioned overwrite of `clickstream`: which files the write tasks make, when the old
// data is deleted, and when the new files become part of the table. The order of delete,
// write and commit was checked in
// https://github.com/apache/spark/blob/master/sql/core/src/main/scala/org/apache/spark/sql/execution/datasources/InsertIntoHadoopFsRelationCommand.scala
// and core/src/main/scala/org/apache/spark/internal/io/HadoopMapReduceCommitProtocol.scala,
// and run on Spark 4.3.0: a job that failed while writing left an empty table with static
// mode and the old table with dynamic mode. File counts were run too.
//
// Simplified on purpose:
// - 4 of 400 tasks and 3 of 30 new days are drawn; the readouts are for the whole job.
// - repartition("event_date") gives each day its own task here. With 200 shuffle partitions
//   two days can also land in one task, and AQE may merge small ones.
// - Both modes stage files in a temporary folder; its real path is longer.
import type { Machine, Outcome } from '../kit/sim'

import { formatMb, list } from './spark-cluster'

export type Shape = 'as-is' | 'by-date' | 'capped'
export type Mode = 'static' | 'dynamic'
export interface WriteConfig {
  shape: Shape
  mode: Mode
}

const ALL_TASKS = 400
const ALL_DAYS = 30
const DAY_MB = 3 * 1_024
/** maxRecordsPerFile splits each day of 30 million rows into files of 5 million. */
const FILES_PER_DAY = 6

/** Days in the table before the write, and days in the new data. */
export const OLD_DAYS = ['12-28', '12-29', '12-30', '12-31'] as const
export const NEW_DAYS = ['12-30', '12-31', '01-01'] as const
export const FOLDERS = ['12-28', '12-29', '12-30', '12-31', '01-01'] as const
const TASKS = 4

export interface WriteTask {
  id: string
  days: readonly string[]
}
export interface DataFile {
  id: string
  day: string
  fresh: boolean
}

/** The write tasks before and after the shuffle that repartition adds. */
export function writeTasks(shape: Shape): WriteTask[] {
  return shape === 'as-is'
    ? Array.from({ length: TASKS }, (_, i) => ({ id: `task ${i}`, days: NEW_DAYS }))
    : NEW_DAYS.map((day, i) => ({ id: `task ${i}`, days: [day] }))
}

/** Files one task writes: one per day it holds, or more with a row limit. */
export function filesOf(shape: Shape, task: WriteTask): DataFile[] {
  const parts = shape === 'capped' ? ['a', 'b'] : ['']
  return task.days.flatMap((day) =>
    parts.map((p) => ({
      id: `${task.id.replace('task ', 'part-')}${p && `-${p}`} ${day}`,
      day,
      fresh: true,
    })),
  )
}

export interface Total {
  tasks: number
  files: number
  mbPerFile: number
}
export function total(shape: Shape): Total {
  const perDay = shape === 'as-is' ? ALL_TASKS : shape === 'by-date' ? 1 : FILES_PER_DAY
  return {
    tasks: shape === 'as-is' ? ALL_TASKS : ALL_DAYS,
    files: perDay * ALL_DAYS,
    mbPerFile: DAY_MB / perDay,
  }
}

export type Phase = 'ready' | 'shaped' | 'deleted' | 'writing' | 'staged' | 'committed' | 'failed'
export interface WriteState {
  phase: Phase
  /** Files readers can see. */
  table: readonly DataFile[]
  /** Files in the temporary folder. */
  staged: readonly DataFile[]
  runs: number
  prediction?: string | null
}
export type WriteEvent =
  { type: 'go' } | { type: 'fail' } | { type: 'retry' } | { type: 'predict'; value: string | null }

export const daysIn = (s: WriteState) => FOLDERS.filter((day) => s.table.some((f) => f.day === day))

type Step = Outcome<WriteState> | null

function go(c: WriteConfig, s: WriteState): Step {
  const tasks = writeTasks(c.shape)
  const files = tasks.flatMap((t) => filesOf(c.shape, t))
  switch (s.phase) {
    case 'ready':
      return {
        state: { ...s, phase: 'shaped' },
        note:
          c.shape === 'as-is'
            ? 'No shuffle before the write. Each of the 4 tasks still holds rows of all 3 days, as they came in.'
            : 'repartition("event_date") shuffles first: all rows of one day are now in one task. Only 3 tasks have rows.',
      }
    case 'shaped':
      if (c.mode === 'static' && s.table.length > 0)
        return {
          state: { ...s, phase: 'deleted', table: [] },
          note: 'Static mode starts by deleting every partition of the table, also the days that are not in the new data. Nothing has been written yet.',
        }
      return write(s, files, tasks)
    case 'deleted':
      return write(s, files, tasks)
    case 'writing':
      return {
        state: { ...s, phase: 'staged', staged: files },
        note: `All tasks are done: ${files.length} files, one for each task and day${c.shape === 'capped' ? ', split at the row limit' : ''}. They wait in a temporary folder, so readers do not see them.`,
      }
    case 'staged': {
      const kept = s.table.filter((f) => !files.some((n) => n.day === f.day))
      const state: WriteState = {
        ...s,
        phase: 'committed',
        staged: [],
        table: [...kept, ...files],
      }
      return {
        state,
        note:
          (c.mode === 'dynamic'
            ? `Job commit: Spark replaces the folders ${list(NEW_DAYS)} with the staged ones and leaves the others alone.`
            : `Job commit: Spark moves the files into their folders and writes _SUCCESS.`) +
          ` The table now has ${daysIn(state).length} days.`,
      }
    }
    default:
      return null
  }
}

function write(s: WriteState, files: DataFile[], tasks: WriteTask[]): Step {
  const half = new Set(tasks.slice(0, Math.ceil(tasks.length / 2)).map((t) => t.id.slice(5)))
  return {
    state: {
      ...s,
      phase: 'writing',
      staged: files.filter((f) => half.has(f.id.slice(5, 6))),
    },
    note: `${half.size} tasks have written their files. A task opens a new file for every day it holds rows of.`,
  }
}

export function writeMachine(c: WriteConfig): Machine<WriteState, WriteEvent> {
  return {
    initial: {
      phase: 'ready',
      table: OLD_DAYS.map((day) => ({ id: `old ${day}`, day, fresh: false })),
      staged: [],
      runs: 1,
    },
    intro:
      'The table has 4 days. The job writes new data for 3 days, two of which exist already. Press Forward and watch the folders.',
    step(s, e) {
      switch (e.type) {
        case 'go':
          return go(c, s)
        case 'predict':
          if (s.phase !== 'shaped' || s.prediction !== undefined) return null
          return {
            state: { ...s, prediction: e.value },
            note: 'Step forward and keep an eye on 12-28.',
          }
        case 'fail':
          if (s.phase === 'committed' || s.phase === 'failed' || s.phase === 'ready') return null
          return {
            state: { ...s, phase: 'failed', staged: [] },
            note:
              s.table.length > 0
                ? 'The job fails and Spark removes the staged files. The old data was not touched yet, so readers still see the table as it was.'
                : 'The job fails and Spark removes the staged files. The old data was deleted before the write began, so the table is empty.',
          }
        case 'retry':
          if (s.phase !== 'failed') return null
          return {
            state: { ...s, phase: 'shaped', runs: s.runs + 1 },
            note:
              s.table.length > 0
                ? 'The job runs again from the start. Nothing has to be repaired first.'
                : 'The job runs again from the start. It can write its 3 days, but 12-28 and 12-29 have to come from a backup.',
          }
      }
    },
    next(s) {
      if (s.phase === 'committed' || s.phase === 'failed') return null
      return s.phase === 'shaped' && s.prediction === undefined ? null : { type: 'go' }
    },
  }
}

const OPTIONS = ['All 5 days', 'Only the 3 new days', 'None'] as const

export function prediction(c: WriteConfig, s: WriteState) {
  const days = daysIn(s).length
  const answer =
    s.phase === 'failed'
      ? days === 0
        ? OPTIONS[2]
        : 'The 4 old days'
      : c.mode === 'dynamic'
        ? OPTIONS[0]
        : OPTIONS[1]
  return {
    question: 'which days will the table have after the job?',
    options: OPTIONS,
    answer,
    why:
      s.phase === 'failed'
        ? c.mode === 'static'
          ? days > 0
            ? 'This run failed before the delete, so the old days are still there. A moment later static mode would have left nothing.'
            : 'Static mode deletes first and writes later, so a failure in between leaves nothing. Table formats such as Iceberg avoid this with an atomic commit.'
          : 'Dynamic mode replaces folders only at the end.'
        : c.mode === 'dynamic'
          ? 'Only partitions with new data were replaced. Check partitionOverwriteMode before you rerun one day.'
          : 'Static mode is the default, and it cleared the whole table. For a daily job set partitionOverwriteMode to dynamic.',
  }
}

export function code(c: WriteConfig): { lines: string[]; mode: number } {
  const shape = c.shape === 'as-is' ? ['(df'] : ['(df', '  .repartition("event_date")']
  const cap = c.shape === 'capped' ? ['  .option("maxRecordsPerFile",', '    5_000_000)'] : []
  const lines = [
    ...shape,
    '  .write.mode("overwrite")',
    '  .option(',
    '    "partitionOverwriteMode",',
    `    "${c.mode}")`,
    ...cap,
    '  .partitionBy("event_date")',
    '  .parquet(path))',
  ]
  return { lines, mode: lines.indexOf(`    "${c.mode}")`) }
}

// Learn step 2: what a reader does for one day of 3 GB.

export const FILE_SIZES_MB = [1, 16, 128, 1_024] as const
export function readDay(fileMb: number) {
  const files = Math.ceil(DAY_MB / fileMb)
  return { files, requests: files * 2 }
}
export const DAY_SIZE = formatMb(DAY_MB)

// Learn step 3: four ways to shape the last stage, with one big day.

export type LastStage = 'none' | 'date' | 'salt' | 'cap'
const DAY_SIZES: Record<string, number> = { '12-30': 1_024, '12-31': 4_096, '01-01': 1_024 }
export interface ShapedTask {
  name: string
  mb: number
  files: { day: string; mb: number }[]
}
export function shapeWrite(how: LastStage): ShapedTask[] {
  const days = Object.entries(DAY_SIZES)
  if (how === 'none')
    return Array.from({ length: TASKS }, (_, i) => {
      const files = days.map(([day, mb]) => ({ day, mb: mb / TASKS }))
      return { name: `task ${i}`, mb: files.reduce((n, f) => n + f.mb, 0), files }
    })
  if (how === 'salt')
    return days
      .flatMap(([day, mb]) => [0, 1].map(() => ({ day, mb: mb / 2 })))
      .map((file, i) => ({ name: `task ${i}`, mb: file.mb, files: [file] }))
  return days.map(([day, mb], i) => {
    const parts = how === 'cap' ? Math.ceil(mb / 1_024) : 1
    return {
      name: `task ${i}`,
      mb,
      files: Array.from({ length: parts }, () => ({ day, mb: mb / parts })),
    }
  })
}

// Learn step 4: the two modes for a job that rewrites one country.

export const HOMES = ['JP', 'SG', 'TH', 'VN'] as const
/** `day` holds the value of the partition column, here a country. */
export interface OverwriteState {
  mode: Mode | null
  table: readonly DataFile[]
}
export const overwriteMachine: Machine<OverwriteState, Mode> = {
  initial: {
    mode: null,
    table: HOMES.map((day) => ({ id: `old ${day}`, day, fresh: false })),
  },
  intro:
    'customers has one folder per country. A fix writes only the rows of TH again, with mode("overwrite"). Try one mode, press Back, and try the other.',
  step(s, mode) {
    if (s.mode !== null) return null
    const fresh = { id: 'part-0 TH', day: 'TH', fresh: true }
    return {
      state: {
        mode,
        table: [...(mode === 'dynamic' ? s.table.filter((f) => f.day !== 'TH') : []), fresh],
      },
      note:
        mode === 'static'
          ? 'Every partition was deleted before the write. The job is green in the UI, and three countries are gone.'
          : 'Only the partition that has new data was replaced. The other three countries were not touched.',
    }
  },
  next: () => null,
}

// Learn step 5: folders a partition column makes for 3 TB of clickstream.

export type Column = 'event_date' | 'user_id' | 'event_type'
export const COLUMNS: Record<
  Column,
  { folders: string; sample: readonly [string, string][]; note: string }
> = {
  event_date: {
    folders: '365 folders',
    sample: [
      ['event_date=2026-12-29', '8.1 GB'],
      ['event_date=2026-12-30', '8.6 GB'],
      ['event_date=2026-12-31', '9.0 GB'],
    ],
    note: 'Even folders of a few good files each. A report on one day opens one folder of 365.',
  },
  user_id: {
    folders: '40 million folders',
    sample: [
      ['user_id=1', '85 KB'],
      ['user_id=2', '40 KB'],
      ['user_id=3', '110 KB'],
    ],
    note: 'Every folder holds at least one tiny file. Listing 40 million folders takes longer than reading the data.',
  },
  event_type: {
    folders: '6 folders',
    sample: [
      ['event_type=view', '2.2 TB'],
      ['event_type=click', '760 GB'],
      ['event_type=refund', '2 GB'],
    ],
    note: 'Very uneven: a report on views still reads 2.2 TB, and the task that writes them works long after the others.',
  },
}
