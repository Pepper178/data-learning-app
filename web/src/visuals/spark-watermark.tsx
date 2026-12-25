import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { plural } from './models/spark-cluster'
import {
  asking,
  checkpointMachine,
  closedBy,
  code,
  DELAY,
  label,
  ownClicks,
  prediction,
  stateGb,
  streamMachine,
  toTime,
  TRIGGERS,
  WINDOWS,
  writes,
  type CheckpointEvent,
  type CheckpointState,
  type Delay,
  type OutputMode,
  type TriggerKind,
} from './models/spark-watermark'

const DELAYS = [
  { value: '10', label: '10 minutes' },
  { value: '20', label: '20 minutes' },
  { value: 'none', label: 'No watermark' },
] as const
const DELAY_OF: Record<(typeof DELAYS)[number]['value'], Delay> = { '10': 10, '20': 20, none: null }

export default function SparkWatermark() {
  const [delay, setDelay] = useState<keyof typeof DELAY_OF>('10')
  return (
    <VisualFrame id="spark-watermark">
      {({ reducedMotion }) => (
        <>
          <Choice label="Watermark delay" options={DELAYS} value={delay} onChange={setDelay} />
          <Stream key={delay} delay={DELAY_OF[delay]} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const time = (min: number | null) => (min === null ? 'none' : toTime(min))

function Stream({ delay, still }: { delay: Delay; still: boolean }) {
  const machine = useMemo(() => streamMachine(delay), [delay])
  const sim = useSim(machine)
  const s = sim.state
  const own = ownClicks(s)
  const last = s.batches - 1
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="The query" lines={code(delay)} />
          <div className="readouts">
            <Readout value={time(s.watermark)} label="watermark of this batch" />
            <Readout value={time(s.lateLine)} label="late rows judged by" />
            <Readout value={String(s.open.length)} label="windows in state" />
            <Readout
              value={String(s.dropped)}
              label="clicks dropped as late"
              tone={s.dropped > 0 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">
            The watermark of a batch is the latest event time seen before it, minus the delay.
            {delay === null &&
              ' Without a watermark, append mode is not allowed for this query, so it runs in update mode.'}
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Place name="Kafka, not read yet" kind="store" empty="no new clicks">
          {s.waiting.map((t, i) => (
            <Token key={i} id={`${s.batches} ${i}`}>
              {t}
            </Token>
          ))}
        </Place>
        <Place
          name="Rows of the last batch"
          kind="process"
          empty={s.batches === 0 ? 'no batch yet' : 'none: a batch without new clicks'}
          {...(s.batches > 0 && { word: `batch ${last}` })}
        >
          {s.read.map((r, i) => (
            <Token
              key={i}
              id={`${last} ${i}`}
              {...(r.late ? { state: 'failed' as const, word: 'dropped' } : { word: 'counted' })}
            >
              {r.time}
            </Token>
          ))}
        </Place>
        <Place name="State store: open windows" kind="store">
          {s.open.map((w) => (
            <Token key={w.start} id={`open ${w.start}`} rev={w.count}>
              {label(w.start)}: <strong>{w.count}</strong>
            </Token>
          ))}
        </Place>
        <Place name="Sink table" kind="store" empty="nothing written yet">
          {s.sink.map((w) => (
            <Token
              key={w.start}
              id={`sink ${w.start}`}
              from={`open ${w.start}`}
              rev={w.count}
              {...(w.batch === last
                ? { state: 'new' as const, word: 'written now' }
                : { word: `batch ${w.batch}` })}
            >
              {label(w.start)}: <strong>{w.count}</strong>
            </Token>
          ))}
        </Place>
      </Scene>
      <SimActions
        sim={sim}
        label="Send a click from"
        actions={[
          { label: `${own.onTime}, on time`, event: { type: 'send', times: [own.onTime] } },
          { label: `${own.late}, 8 min late`, event: { type: 'send', times: [own.late] } },
          { label: `${own.veryLate}, 35 min late`, event: { type: 'send', times: [own.veryLate] } },
          { label: 'Run the batch now', event: { type: 'batch' } },
        ]}
      />
      <SimPlayer sim={sim} />
      {(asking(s) || s.prediction !== undefined) && (
        <Predict
          {...prediction(s, delay)}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={!asking(s)}
        />
      )}
    </SimColumns>
  )
}

// Small views for the Learn steps.

const TRIGGER_CHOICE = (Object.keys(TRIGGERS) as TriggerKind[]).map((value) => ({
  value,
  label: TRIGGERS[value].label,
}))

/** Learn step 1: three triggers, the same three batches. */
export function SparkMicroBatches() {
  const [kind, setKind] = useState<TriggerKind>('default')
  const t = TRIGGERS[kind]
  return (
    <VisualFrame id="spark-micro-batches">
      {() => (
        <>
          <Choice label="Trigger" options={TRIGGER_CHOICE} value={kind} onChange={setKind} />
          <div className="scene">
            <Place name="Micro-batches of 20 seconds each" kind="process" stack>
              {t.starts.map((start, i) => (
                <Token key={i} id={`batch-${i}`} word={`starts ${start}`}>
                  <strong>batch {i}</strong>: offsets {i * 100 + 1} to {(i + 1) * 100}
                </Token>
              ))}
              <Token id="then">then: {t.then}</Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {t.note}
          </p>
          <p className="viz__note">
            Example: 300 rows wait in Kafka, and maxOffsetsPerTrigger is 100.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const goLabel = (s: CheckpointState) =>
  !s.up
    ? 'Restart the query'
    : !s.offsets
      ? 'Write the offsets'
      : !s.wrote
        ? 'Run the batch'
        : 'Commit'

/** Learn step 2: what a restart finds in the checkpoint. */
export function SparkCheckpoint() {
  const sim = useSim(checkpointMachine)
  const s = sim.state
  return (
    <VisualFrame id="spark-checkpoint">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Streaming query"
              kind="process"
              {...(s.up ? { word: 'running' } : { state: 'failed' as const, word: 'crashed' })}
            >
              <Token id="query">{s.committed ? 'waits for batch 42' : 'works on batch 41'}</Token>
            </Place>
            <Place name="Checkpoint" kind="store" stack>
              <Token id="b40">batch 40: offsets, commit</Token>
              {s.offsets && (
                <Token id="b41" rev={String(s.committed)}>
                  batch 41: offsets 801 to 900{s.committed && ', commit'}
                </Token>
              )}
            </Place>
            <Place name="Sink" kind="store" empty="nothing of batch 41">
              {s.written > 0 && (
                <Token
                  id="rows"
                  rev={s.written}
                  {...(s.written > 1 && { state: 'waiting' as const, word: `${s.written} times` })}
                >
                  rows 801 to 900
                </Token>
              )}
            </Place>
          </Scene>
          <MiniSim<CheckpointState, CheckpointEvent>
            sim={sim}
            label="Batch 41"
            actions={[
              { label: goLabel(s), event: 'go' },
              { label: 'Crash', event: 'crash' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: ids kept by a deduplication, with and without a limit. */
export function SparkStateGrowth() {
  const [days, setDays] = useState(4)
  const gb = stateGb(days)
  const most = stateGb(14).forever
  return (
    <VisualFrame id="spark-state-growth">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Days the query has run"
              min={1}
              max={14}
              value={days}
              onChange={setDays}
            />
          </div>
          <div className="scene">
            <Place name="payment_id values in state" kind="store" stack>
              <ol className="bars">
                {[
                  { name: 'no limit', gb: gb.forever },
                  { name: '1 day limit', gb: gb.bounded },
                ].map((r) => (
                  <li key={r.name} className="bar-row">
                    <span className="bar-row__name">{r.name}</span>
                    <span className="bar-row__track" aria-hidden="true">
                      <span
                        className={`bar-row__fill${r.gb > gb.bounded ? ' is-hot' : ''}`}
                        style={{ width: `${(r.gb / most) * 100}%` }}
                      />
                    </span>
                    <span className="bar-row__value">{r.gb} GB</span>
                  </li>
                ))}
              </ol>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {days === 1
              ? 'On the first day both keep the same ids.'
              : `Without a limit, all ids of ${plural(days, 'day')} are kept, because an old one could still come back. With the limit, ids older than a day are forgotten.`}
          </p>
          <p className="viz__note">
            Example: 20 GB of ids per day. The limit is a watermark of 1 day with
            dropDuplicatesWithinWatermark.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the line that moves with the latest event. */
export function SparkWatermarkLine() {
  const [latest, setLatest] = useState(551)
  const closed = closedBy(latest)
  const line = latest - DELAY
  const late = closed.some((w) => w === WINDOWS[0])
  return (
    <VisualFrame id="spark-watermark-line">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Latest event so far"
              min={535}
              max={565}
              value={latest}
              onChange={setLatest}
              format={toTime}
            />
          </div>
          <div className="scene">
            <Place name="Windows" stack word={`watermark ${toTime(line)}`}>
              {WINDOWS.map((w) => (
                <Token
                  key={w}
                  id={`window-${w}`}
                  {...(closed.includes(w)
                    ? { state: 'stale' as const, word: 'closed, written' }
                    : { state: 'active' as const, word: 'open, in state' })}
                >
                  {label(w)}
                </Token>
              ))}
            </Place>
            <Place name="A click from 08:44 arrives">
              <Token id="late" {...(late && { state: 'failed' as const, word: 'too late' })}>
                {late ? 'dropped' : 'counts in 08:40–08:50'}
              </Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {toTime(latest)} minus 10 minutes is {toTime(line)}. {plural(closed.length, 'window')}{' '}
            ended by then, {WINDOWS.length - closed.length} can still change.
          </p>
          <p className="viz__note">
            The view assumes that the watermark has stood there for some batches.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const MODES = (['append', 'update', 'complete'] as const).map((value) => ({ value, label: value }))
const MODE_NOTE: Record<OutputMode, string> = {
  append: 'Only the window that can no longer change. It is written once, and late by the delay.',
  update:
    'Every window this batch changed. The sink must replace the old row, for example with MERGE.',
  complete: 'The whole result, every batch. Nothing leaves the state, so use it for small results.',
}

/** Learn step 5: the same batch, three output modes. */
export function SparkOutputModes() {
  const [mode, setMode] = useState<OutputMode>('append')
  const out = writes(mode)
  return (
    <VisualFrame id="spark-output-modes">
      {() => (
        <>
          <Choice label="Output mode" options={MODES} value={mode} onChange={setMode} />
          <div className="scene">
            <Place name="Counts after this batch" stack>
              {writes('complete').map((r) => (
                <Token key={r.start} id={`count-${r.start}`} word={r.change}>
                  {label(r.start)}: <strong>{r.count}</strong>
                </Token>
              ))}
            </Place>
            <Place name="Written to the sink" kind="store" word={plural(out.length, 'row')}>
              {out.map((r) => (
                <Token key={r.start} id={`out-${r.start}`}>
                  {label(r.start)}: <strong>{r.count}</strong>
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {MODE_NOTE[mode]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
