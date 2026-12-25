import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { run, send, stateOf, type History } from './kit/sim'
import {
  asking,
  checkpointMachine,
  closedBy,
  code,
  prediction,
  streamMachine,
  toMin,
  toTime,
  writes,
  type Delay,
  type StreamEvent,
  type StreamState,
} from './models/spark-watermark'
import SparkWatermark, {
  SparkCheckpoint,
  SparkMicroBatches,
  SparkOutputModes,
  SparkStateGrowth,
  SparkWatermarkLine,
} from './spark-watermark'

const SKIP: StreamEvent = { type: 'predict', value: null }
type Past = History<StreamState, StreamEvent>

function finish(delay: Delay, h: Past = []): Past {
  const m = streamMachine(delay)
  for (;;) {
    const longer = send(m, h, m.next(stateOf(m, h)) ?? SKIP)
    if (longer === h) return h
    h = longer
  }
}
/** One row per batch: watermark, dropped so far, windows in state, windows written. */
function table(h: Past) {
  return h.flatMap(({ event, state: s }) =>
    event.type !== 'batch'
      ? []
      : [
          [
            s.watermark === null ? '' : toTime(s.watermark),
            s.dropped,
            s.open.length,
            s.sink
              .filter((w) => w.batch === s.batches - 1)
              .map((w) => `${toTime(w.start)} ${w.count}`)
              .join(),
          ],
        ],
  )
}

// Printed by real runs of these queries on Spark 4.3.0.
describe('spark-watermark model matches Spark 4.3.0', () => {
  test('10 minutes, append', () => {
    expect(table(finish(10))).toEqual([
      ['', 0, 1, ''],
      ['11:54', 0, 2, ''],
      ['12:03', 0, 3, '11:50 1'],
      ['12:11', 1, 2, '12:00 3'],
      ['12:15', 1, 3, ''],
      ['12:22', 1, 2, '12:10 1'],
    ])
  })
  test('20 minutes, append', () => {
    expect(table(finish(20))).toEqual([
      ['', 0, 1, ''],
      ['11:44', 0, 2, ''],
      ['11:53', 0, 4, ''],
      ['12:01', 0, 3, '11:50 2'],
      ['12:05', 0, 4, ''],
      ['12:12', 0, 3, '12:00 3'],
    ])
  })
  test('no watermark, update', () => {
    expect(table(finish(null))).toEqual([
      ['', 0, 1, '12:00 2'],
      ['', 0, 2, '12:00 3,12:10 1'],
      ['', 0, 4, '11:50 1,12:20 1'],
      ['', 0, 4, '11:50 2,12:20 2'],
      ['', 0, 5, '12:20 3,12:30 1'],
    ])
  })
  test('with clicks of the learner in every batch', () => {
    const batches = [
      ['12:01', '12:04', '11:39'],
      ['12:13', '12:08', '11:48'],
      ['12:21', '11:58', '11:56'],
      ['12:25', '11:57', '12:46'],
      ['12:32', '12:27', '12:21'],
    ]
    const events = batches.flatMap((times): StreamEvent[] => [
      { type: 'send', times },
      { type: 'batch' },
    ])
    expect(table(run(streamMachine(10), events))).toEqual([
      ['', 0, 2, ''],
      ['11:54', 0, 2, '11:30 1,11:40 1'],
      ['12:03', 0, 3, '11:50 2'],
      ['12:11', 1, 3, '12:00 3'],
      ['12:36', 1, 2, '12:10 1,12:20 4'],
    ])
  })
})

describe('spark-watermark invariants', () => {
  test('every click is counted once or dropped; a written window never comes back', () => {
    for (const delay of [10, 20] as const)
      for (let at = 0; at < 12; at++) {
        const m = streamMachine(delay)
        const start = finish(delay).slice(0, at)
        const end = stateOf(m, finish(delay, send(m, start, { type: 'send', times: ['11:41'] })))
        const counted = [...end.open, ...end.sink].reduce((n, w) => n + w.count, 0)
        expect(counted + end.dropped).toBe(11)
        expect(new Set(end.sink.map((w) => w.start)).size).toBe(end.sink.length)
      }
  })

  test('the result shown for 11:57 stays the same after later batches', () => {
    for (const delay of [10, 20, null] as const) {
      const h = finish(delay)
      const judged = h.findIndex(
        (e) => e.state.batches > 0 && e.state.read.some((r) => r.time === '11:57'),
      )
      const answers = h.slice(judged).map((e) => prediction(e.state, delay).answer)
      expect(new Set(answers).size).toBe(1)
    }
    // A second click of 11:57, sent by the learner, does not reopen the question.
    const m = streamMachine(20)
    const again = stateOf(m, send(m, finish(20), { type: 'send', times: ['11:57'] }))
    expect(asking(again)).toBe(false)
  })

  test('the prediction is what the batch then does', () => {
    for (const delay of [10, 20, null] as const) {
      const m = streamMachine(delay)
      const h = finish(delay)
      const i = h.findIndex((e) => asking(e.state))
      const before = stateOf(m, h.slice(0, i + 1))
      const after = h.slice(i + 1).find((e) => e.event.type === 'batch')?.state as StreamState
      expect(prediction(before, delay).answer).toBe(prediction(after, delay).answer)
      expect(prediction(before, delay).answer === 'It is dropped').toBe(
        after.read.some((r) => r.late),
      )
      for (const line of code(delay)) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('checkpoint: a crash before the commit runs the batch again, after it nothing', () => {
    const state = (...events: ('go' | 'crash')[]) =>
      stateOf(checkpointMachine, run(checkpointMachine, events))
    expect(state('go', 'go', 'go')).toMatchObject({ written: 1, committed: true })
    expect(state('go', 'go', 'crash', 'go', 'go', 'go')).toMatchObject({
      written: 2,
      committed: true,
    })
    expect(checkpointMachine.step(state('go', 'go', 'go'), 'crash')).toBeNull()
    expect(checkpointMachine.step(state('go', 'go', 'go'), 'go')).toBeNull()
  })

  test('windows close at the line; append and update never write the same row', () => {
    expect(closedBy(toMin('12:19'))).toEqual([toMin('11:50')])
    expect(closedBy(toMin('12:21'))).toEqual([toMin('11:50'), toMin('12:00')])
    expect(writes('append').length + writes('update').length).toBe(writes('complete').length)
  })
})

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = (...names: (string | RegExp)[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent
const forward = (n: number) => {
  for (let i = 0; i < n; i++) press('Forward')
}

describe('spark-watermark visual', () => {
  test('11:58 still counts, 11:57 is dropped', async () => {
    const { container } = render(<SparkWatermark />)
    forward(6)
    // 11:58 is below the watermark, but late rows are judged by the one before it.
    expect(readout('watermark of this batch')).toBe('12:03')
    expect(readout('late rows judged by')).toBe('11:54')
    expect(readout('clicks dropped as late')).toBe('0')
    forward(1)
    pick('It is dropped')
    press('Lock in')
    forward(1)
    expect(place('Rows of the last batch').getByText('dropped')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the learner sends a very late click', () => {
    render(<SparkWatermark />)
    forward(6)
    press(/35 min late/)
    expect(place('Kafka, not read yet').getByText('11:46')).toBeInTheDocument()
    press('Run the batch now')
    expect(place('Rows of the last batch').getByText('dropped')).toBeInTheDocument()
  })

  test('without a watermark every window stays in state', () => {
    render(<SparkWatermark />)
    pick('No watermark')
    forward(7)
    press('Skip')
    forward(5)
    expect(readout('windows in state')).toBe('5')
    expect(readout('clicks dropped as late')).toBe('0')
  })
})

describe('small views', () => {
  test('spark-micro-batches', async () => {
    const { container } = render(<SparkMicroBatches />)
    pick('availableNow')
    expect(screen.getAllByText(/the query ends/).length).toBeGreaterThan(0)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-checkpoint', async () => {
    const { container } = render(<SparkCheckpoint />)
    press('Write the offsets', 'Run the batch', 'Crash', 'Restart the query', 'Run the batch')
    expect(screen.getByText('2 times')).toBeInTheDocument()
    press('Commit')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-state-growth', async () => {
    const { container } = render(<SparkStateGrowth />)
    expect(screen.getByText('350 GB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-watermark-line', async () => {
    const { container } = render(<SparkWatermarkLine />)
    expect(screen.getByText('too late')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '729' } })
    expect(screen.queryByText('too late')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-output-modes', async () => {
    const { container } = render(<SparkOutputModes />)
    expect(screen.getByText('1 row')).toBeInTheDocument()
    pick('complete')
    expect(screen.getByText('3 rows')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
