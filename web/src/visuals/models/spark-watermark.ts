// Clicks counted per 10-minute window of event time, with withWatermark on event_time. Clicks
// wait in Kafka; each micro-batch takes all of them. The watermark a batch uses is the latest
// event time seen before it, minus the delay. Since Spark 3.4 rows are judged late with the
// watermark of the batch before, while windows close with the current one. Batches, counts,
// drops and output were checked by running this query on Spark 4.3.0 (see the tests).
// https://spark.apache.org/docs/latest/streaming/apis-on-dataframes-and-datasets.html
import type { Machine } from '../kit/sim'

import { list, plural } from './spark-cluster'

/** Minutes of delay; null: no watermark. */
export type Delay = 10 | 20 | null

const ARRIVALS: readonly (readonly string[])[] = [
  ['12:01', '12:04'],
  ['12:13', '12:08'],
  ['12:21', '11:58'],
  ['12:25', '11:57'],
  ['12:32', '12:27'],
]
const START = '12:00'

export function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}
export function toTime(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}
const windowOf = (min: number) => Math.floor(min / 10) * 10
export const label = (start: number) => `${toTime(start)}–${toTime(start + 10)}`

export interface Count {
  start: number
  count: number
}
export interface StreamState {
  /** Batches done. */
  batches: number
  /** How many of the prepared arrivals were sent. */
  sent: number
  waiting: readonly string[]
  /** The rows of the last batch. */
  read: readonly { time: string; late: boolean }[]
  open: readonly Count[]
  sink: readonly (Count & { batch: number })[]
  latest: number | null
  /** The watermark the last batch ran with, and the one of the batch before it. */
  watermark: number | null
  lateLine: number | null
  dropped: number
  prediction?: string | null
  /** What the batch did with the prepared click of 11:57. */
  verdict?: 'late' | 'counted'
}
export type StreamEvent =
  | { type: 'send'; times: readonly string[]; prepared?: boolean }
  | { type: 'batch' }
  | { type: 'predict'; value: string | null }

const ended = (start: number, line: number | null) => line !== null && start + 10 <= line
const nextWatermark = (s: StreamState, delay: Delay) =>
  delay === null || s.latest === null ? null : s.latest - delay

/** A batch runs for new rows, or for a watermark that moved. */
const hasWork = (s: StreamState, delay: Delay) =>
  s.waiting.length > 0 || nextWatermark(s, delay) !== s.watermark

function batch(s: StreamState, delay: Delay): StreamState {
  const watermark = nextWatermark(s, delay)
  const lateLine = s.watermark
  const read = s.waiting.map((time) => ({ time, late: ended(windowOf(toMin(time)), lateLine) }))
  const counts = new Map(s.open.map((w) => [w.start, w.count]))
  const changed = new Set<number>()
  for (const r of read) {
    if (r.late) continue
    const start = windowOf(toMin(r.time))
    counts.set(start, (counts.get(start) ?? 0) + 1)
    changed.add(start)
  }
  const all = [...counts]
    .map(([start, count]) => ({ start, count }))
    .toSorted((a, b) => a.start - b.start)
  const batchNo = s.batches
  const closed = all.filter((w) => ended(w.start, watermark))
  const judged = asking(s) ? read.find((r) => r.time === '11:57') : undefined
  return {
    ...s,
    ...(judged && { verdict: judged.late ? 'late' : 'counted' }),
    batches: s.batches + 1,
    waiting: [],
    read,
    open: all.filter((w) => !closed.includes(w)),
    sink:
      delay === null
        ? all.map((w) =>
            changed.has(w.start)
              ? { ...w, batch: batchNo }
              : { ...w, batch: s.sink.find((x) => x.start === w.start)?.batch ?? batchNo },
          )
        : [...s.sink, ...closed.map((w) => ({ ...w, batch: batchNo }))],
    latest: read.reduce<number | null>((m, r) => Math.max(m ?? 0, toMin(r.time)), s.latest),
    watermark,
    lateLine,
    dropped: s.dropped + read.filter((r) => r.late).length,
  }
}

function batchNote(s: StreamState, before: StreamState, delay: Delay): string {
  const n = before.batches
  const late = s.read.filter((r) => r.late).map((r) => r.time)
  if (delay === null)
    return `Batch ${n} counts every click and updates its windows in the sink. No window is ever final, so all ${s.open.length} stay in state.`
  const closed = s.sink.slice(before.sink.length).map((w) => label(w.start))
  // Below the watermark in use, but saved by the one before.
  const saved = s.read
    .filter((r) => !r.late && ended(windowOf(toMin(r.time)), s.watermark))
    .map((r) => r.time)
  return [
    s.watermark === null
      ? `Batch ${n} runs without a watermark: no event time was seen before it.`
      : `Batch ${n} runs with watermark ${toTime(s.watermark)}${s.read.length === 0 ? ' and no new clicks, only because the watermark moved' : ''}.`,
    late.length > 0
      ? `${list(late)} ${late.length === 1 ? 'is' : 'are'} dropped: the window ended before ${toTime(s.lateLine ?? 0)}, the watermark of the batch before.`
      : '',
    saved.length > 0
      ? `${list(saved)} still ${saved.length === 1 ? 'counts' : 'count'}: late rows are judged by the watermark of the batch before${s.lateLine === null ? ', and there was none' : `, ${toTime(s.lateLine)}`}.`
      : '',
    closed.length > 0
      ? `${plural(closed.length, 'window')} ended: ${list(closed)}. Spark writes ${closed.length === 1 ? 'it' : 'them'} to the sink and forgets the state.`
      : 'No open window has ended, so nothing is written.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** The learner's own clicks, relative to the latest one so far. */
export function ownClicks(s: StreamState): { onTime: string; late: string; veryLate: string } {
  const latest = [...s.waiting.map(toMin), s.latest ?? toMin(START)].reduce((a, b) =>
    Math.max(a, b),
  )
  return { onTime: toTime(latest + 4), late: toTime(latest - 8), veryLate: toTime(latest - 35) }
}

const MAX_WAITING = 6
export const asking = (s: StreamState) =>
  s.sent === 4 && s.verdict === undefined && s.waiting.includes('11:57')

export function streamMachine(delay: Delay): Machine<StreamState, StreamEvent> {
  return {
    initial: {
      batches: 0,
      sent: 0,
      waiting: [],
      read: [],
      open: [],
      sink: [],
      latest: null,
      watermark: null,
      lateLine: null,
      dropped: 0,
    },
    intro:
      'Clicks arrive in Kafka with the time they happened. Press Forward, or send clicks of your own at any moment.',
    step(s, e) {
      switch (e.type) {
        case 'predict':
          if (!asking(s) || s.prediction !== undefined) return null
          return { state: { ...s, prediction: e.value }, note: 'Step forward: the batch runs now.' }
        case 'send':
          if (s.waiting.length + e.times.length > MAX_WAITING) return null
          return {
            state: {
              ...s,
              waiting: [...s.waiting, ...e.times],
              sent: s.sent + (e.prepared ? 1 : 0),
            },
            note: `${e.times.length === 1 ? 'A click' : 'Clicks'} from ${list(e.times)} ${e.times.length === 1 ? 'waits' : 'wait'} in Kafka. Nothing is judged late before a batch reads it.`,
          }
        case 'batch': {
          if (!hasWork(s, delay) || (asking(s) && s.prediction === undefined)) return null
          const state = batch(s, delay)
          return { state, note: batchNote(state, s, delay) }
        }
      }
    },
    next(s) {
      if (asking(s) && s.prediction === undefined) return null
      const times = ARRIVALS[s.sent]
      if (s.waiting.length === 0 && times) return { type: 'send', times, prepared: true }
      return hasWork(s, delay) ? { type: 'batch' } : null
    },
  }
}

const OPTIONS = {
  dropped: 'It is dropped',
  counted: 'It counts in 11:50–12:00',
  moved: 'It counts in 12:20–12:30',
} as const

/** While the click waits, the coming batch judges it by the watermark of the last batch. */
export function prediction(s: StreamState, delay: Delay) {
  const late = s.verdict ? s.verdict === 'late' : ended(windowOf(toMin('11:57')), s.watermark)
  return {
    question: 'what will the next batch do with the click of 11:57?',
    options: Object.values(OPTIONS),
    answer: late ? OPTIONS.dropped : OPTIONS.counted,
    why: late
      ? 'Its window ended before the watermark. Look at numRowsDroppedByWatermark in the query progress to see how many rows you lose.'
      : delay === null
        ? 'Without a watermark no row is ever too late. The price is state that never shrinks.'
        : 'The longer delay kept its window open. The price is more state and later results.',
  }
}

export function code(delay: Delay): string[] {
  return [
    '(clicks',
    ...(delay === null ? [] : ['  .withWatermark(', `    "event_time", "${delay} minutes")`]),
    '  .groupBy(window("event_time",',
    '    "10 minutes"))',
    '  .count()',
    '  .writeStream',
    `  .outputMode("${delay === null ? 'update' : 'append'}")`,
    '  .option("checkpointLocation",',
    '    checkpoint)',
    // A table sink only appends, so changed counts need a MERGE per batch.
    ...(delay === null
      ? ['  .foreachBatch(merge_counts)', '  .start())']
      : ['  .toTable("clicks_10min"))']),
  ]
}

// Learn step 1: when batches start.

export type TriggerKind = 'default' | 'minute' | 'available'
export const TRIGGERS: Record<
  TriggerKind,
  { label: string; starts: readonly string[]; then: string; note: string }
> = {
  default: {
    label: 'No trigger',
    starts: ['10:00:00', '10:00:20', '10:00:40'],
    then: 'waits for new rows, then starts at once',
    note: 'The next batch starts as soon as the last one ends. Lowest delay, and the cluster is always on.',
  },
  minute: {
    label: 'processingTime 1 minute',
    starts: ['10:00:00', '10:01:00', '10:02:00'],
    then: 'next batch at 10:03:00',
    note: 'One batch per minute, even if the last one took only 20 seconds. The cluster is always on.',
  },
  available: {
    label: 'availableNow',
    starts: ['10:00:00', '10:00:20', '10:00:40'],
    then: 'the query ends at 10:01:00',
    note: 'It works through all that was there at the start, then stops. The cluster can stop too.',
  },
}

// Learn step 2: offsets first, commit last.

export interface CheckpointState {
  up: boolean
  offsets: boolean
  written: number
  /** This attempt of the batch has written its result. */
  wrote: boolean
  committed: boolean
}
export type CheckpointEvent = 'go' | 'crash'
export const checkpointMachine: Machine<CheckpointState, CheckpointEvent> = {
  initial: { up: true, offsets: false, written: 0, wrote: false, committed: false },
  intro:
    'Batch 811 is committed. Kafka has new rows up to offset 900. Crash the query whenever you like.',
  step(s, e) {
    if (e === 'crash') {
      if (!s.up || s.committed) return null
      return {
        state: { ...s, up: false, wrote: false },
        note: s.offsets
          ? 'The query is gone. The checkpoint has the offsets of batch 812 and no commit for it.'
          : 'The query is gone. The checkpoint knows only batch 811, which is committed.',
      }
    }
    if (!s.up)
      return {
        state: { ...s, up: true },
        note: s.offsets
          ? 'Spark finds batch 812 without a commit, so it runs that batch again with the same offsets, even if Kafka has more rows now.'
          : 'Spark finds nothing open and plans batch 812 as usual.',
      }
    if (!s.offsets)
      return {
        state: { ...s, offsets: true },
        note: 'First the driver writes which offsets batch 812 will read. Only then may the batch run.',
      }
    if (s.committed) return null
    if (!s.wrote)
      return {
        state: { ...s, written: s.written + 1, wrote: true },
        note:
          s.written === 0
            ? 'The batch reads 801 to 900 and writes its result to the sink.'
            : 'The same rows are written again. An Iceberg table sees that batch 812 is there already; a Kafka topic now has them more than once.',
      }
    return {
      state: { ...s, committed: true },
      note: 'The commit is written last. From now on batch 812 is never run again.',
    }
  },
  next: () => null,
}

// Learn step 3: state of a deduplication.

export const GB_PER_DAY = 50
export const stateGb = (days: number) => ({
  forever: days * GB_PER_DAY,
  bounded: Math.min(days, 1) * GB_PER_DAY,
})

// Learn step 4: one watermark, four windows.

export const WINDOWS = [710, 720, 730, 740] as const
export const DELAY = 10
export const closedBy = (latest: number) => WINDOWS.filter((w) => ended(w, latest - DELAY))

// Learn step 5: what one batch writes.

export type OutputMode = 'append' | 'update' | 'complete'
/** The batch adds a click to 12:10, opens 12:20, and its watermark closes 12:00. */
export const RESULT = [
  { start: 720, count: 3, change: 'closed now' },
  { start: 730, count: 2, change: 'count changed' },
  { start: 740, count: 1, change: 'new' },
] as const
export const writes = (mode: OutputMode) =>
  RESULT.filter((r) => mode === 'complete' || (mode === 'append') === (r.change === 'closed now'))
