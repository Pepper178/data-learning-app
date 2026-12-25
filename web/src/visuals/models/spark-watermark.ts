// Count clickstream events per 10-minute window of event time, with
// withWatermark("event_time", "10 minutes"), one micro-batch per step. The watermark used
// in a batch is the max event time seen before it, minus 10 minutes. Since Spark 3.4 rows are
// filtered as late with the watermark of the batch before, while windows close with the current
// one. Batches, counts, drops and output checked by running this query on Spark 4.3.0.
export interface Event {
  time: string
  late: boolean
}

export interface BatchState {
  batch: number
  events: Event[]
  watermark: string | null
  /** The watermark of the batch before, which decides what is too late. */
  lateWatermark: string | null
  state: { window: string; count: number }[]
  emitted: { window: string; count: number }[]
  dropped: number
}

const BATCHES: string[][] = [
  ['12:01', '12:04'],
  ['12:13', '12:08'],
  ['12:21', '11:58'],
  ['12:25', '11:57'],
  ['12:32', '12:27'],
  [],
]
export const STEPS = BATCHES.length
const DELAY = 10

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}
function toTime(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}
function windowOf(min: number): number {
  return Math.floor(min / 10) * 10
}
function label(start: number): string {
  return `${toTime(start)}–${toTime(start + 10)}`
}

/**
 * State after batch `step`. Each batch runs with the watermark from the end of the batch
 * before (max event time seen − 10 min): it writes out, then forgets, windows that end at or
 * before it. A row is dropped as late only if its window ended by the watermark of the batch
 * before that. The last step is a no-data batch that Spark runs only because the watermark moved.
 */
export function run(step: number, useWatermark: boolean): BatchState {
  const counts = new Map<number, number>()
  let emitted: { window: string; count: number }[] = []
  let maxSeen = -Infinity
  let dropped = 0
  let events: Event[] = []
  let inEffect = -Infinity
  let lateLine = -Infinity
  for (let b = 0; b <= step; b++) {
    lateLine = inEffect
    inEffect = useWatermark && maxSeen > -Infinity ? maxSeen - DELAY : -Infinity
    emitted = []
    events = (BATCHES[b] ?? []).map((t) => ({ time: t, late: windowOf(toMin(t)) + 10 <= lateLine }))
    for (const e of events) {
      const m = toMin(e.time)
      if (e.late) {
        dropped++
        continue
      }
      counts.set(windowOf(m), (counts.get(windowOf(m)) ?? 0) + 1)
    }
    if (useWatermark) {
      for (const [start, count] of [...counts].sort((x, y) => x[0] - y[0])) {
        if (start + 10 <= inEffect) {
          emitted.push({ window: label(start), count })
          counts.delete(start)
        }
      }
    }
    for (const e of events) maxSeen = Math.max(maxSeen, toMin(e.time))
  }
  return {
    batch: step,
    events,
    watermark: useWatermark && inEffect > -Infinity ? toTime(inEffect) : null,
    lateWatermark: useWatermark && lateLine > -Infinity ? toTime(lateLine) : null,
    state: [...counts]
      .sort((x, y) => x[0] - y[0])
      .map(([st, c]) => ({ window: label(st), count: c })),
    emitted,
    dropped,
  }
}

export function captions(useWatermark: boolean): string[] {
  return useWatermark
    ? [
        'Batch 0: two events in the 12:00 window. No watermark yet; after this batch it becomes 12:04 − 10 min = 11:54.',
        'Batch 1 runs with watermark 11:54. 12:08 is out of order, but its window is open, so it counts.',
        'Batch 2 runs with watermark 12:03. 11:58 is below it but still counts: late rows are judged by the watermark of the batch before, 11:54. Its window, 11:50–12:00, has now ended, so Spark writes it out with 1 event.',
        'Batch 3 runs with watermark 12:11, which closes the 12:00 window: Spark writes it out and removes its state. 11:57 is dropped: its window ended before 12:03, the watermark of the batch before.',
        'Batch 4 runs with watermark 12:15. No window closes yet; after the batch, the watermark moves to 12:22.',
        'No new events, but the watermark moved, so Spark runs a no-data batch: it closes the 12:10 window and writes it out.',
      ]
    : [
        'Batch 0: two events in the 12:00 window.',
        'Batch 1: 12:08 is out of order and still counts.',
        'Batch 2: 11:58 arrives 23 minutes late. Without a watermark, Spark keeps every window forever, so it still counts.',
        'Batch 3: 11:57 changes the 11:50 window again. No window is ever final, so append mode is not allowed.',
        'Batch 4: state holds every window ever seen, and it keeps growing for as long as the query runs.',
        'No new events and no watermark, so there is nothing to close and nothing to write.',
      ]
}
