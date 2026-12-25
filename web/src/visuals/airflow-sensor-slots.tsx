import { useMemo, useState } from 'react'

import { SlotGrid } from './airflow-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { PredictOnce } from './predict-once'

import {
  clock,
  code,
  codeLines,
  heldHours,
  HOURS,
  JOBS,
  landed,
  LANDS,
  nightMachine,
  SENSORS,
  SLOTS,
  type Mode,
  type NightState,
  type SensorState,
} from './models/airflow-sensor-slots'
import {
  ASSET_CODE,
  assetMachine,
  parkMachine,
  pokeMachine,
  type AssetEvent,
  type AssetState,
  type ParkEvent,
  type ParkMode,
  type ParkState,
  type PokeEvent,
  type PokeState,
} from './models/airflow-waiting-views'

const MODES = [
  { value: 'poke', label: 'Poke' },
  { value: 'reschedule', label: 'Reschedule' },
  { value: 'deferrable', label: 'Deferrable' },
] as const

const SENSOR_STATE: Record<SensorState, PartState> = {
  scheduled: 'idle',
  running: 'waiting',
  up_for_reschedule: 'waiting',
  deferred: 'waiting',
  success: 'idle',
  failed: 'failed',
}

const COLUMNS = Array.from({ length: HOURS }, (_, h) => String(h).padStart(2, '0'))

export default function AirflowSensorSlots() {
  const [mode, setMode] = useState<Mode>('poke')
  return (
    <VisualFrame id="airflow-sensor-slots">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="How do the sensors wait?"
            options={MODES}
            value={mode}
            onChange={setMode}
          />
          <Night key={mode} mode={mode} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function NightScene({ mode, s, still }: { mode: Mode; s: NightState; still: boolean }) {
  const now = s.hours.at(-1)
  const parked = SENSORS.filter((n) => s.sensors[n] === 'deferred')
  const jobsLeft = JOBS - s.jobsDone
  return (
    <div className="scene-airflow">
      <Scene still={still}>
        <Place name="Object storage" kind="store" stack>
          {SENSORS.map((n) => {
            const there = landed(s, n)
            const lost = n === 'C' && s.lost
            return (
              <Token
                key={n}
                id={`file-${n}`}
                rev={`${there} ${lost}`}
                state={there ? 'idle' : 'stale'}
                word={there ? 'there' : lost ? 'will not come' : `due ${clock(LANDS[n])}`}
              >
                file {n}
              </Token>
            )
          })}
        </Place>
        <Place name="Worker" kind="process" word={`${SLOTS} slots`} stack>
          {Array.from({ length: SLOTS }, (_, i) => {
            const holder = now?.slots[i] ?? null
            const sensor = holder !== null && holder !== 'job'
            return (
              <Token
                key={i}
                id={`slot-${i}`}
                rev={String(holder)}
                state={sensor ? 'waiting' : holder ? 'active' : 'idle'}
                word={sensor ? 'asleep' : holder ? 'works' : 'free'}
              >
                {i + 1}: {sensor ? `sensor ${holder}` : (holder ?? 'empty')}
              </Token>
            )
          })}
        </Place>
        <Place
          name="Triggerer"
          kind="process"
          stack
          {...(s.triggerer ? { word: 'up' } : { state: 'failed', word: 'stopped' })}
          empty={mode === 'deferrable' ? 'no waits' : 'not used in this mode'}
        >
          {parked.map((n) => (
            <Token
              key={n}
              id={`trigger-${n}`}
              from={`row-${n}`}
              state={s.triggerer ? 'waiting' : 'stale'}
              word={s.triggerer ? 'watching' : 'nobody watches'}
            >
              file {n}
            </Token>
          ))}
        </Place>
        <Place name="Metadata database" kind="store" stack>
          {SENSORS.map((n) => (
            <Token
              key={n}
              id={`row-${n}`}
              rev={s.sensors[n]}
              state={SENSOR_STATE[s.sensors[n]]}
              word={s.sensors[n]}
            >
              sensor {n}
            </Token>
          ))}
          <Token
            id="jobs"
            rev={jobsLeft}
            state={jobsLeft > 0 ? 'waiting' : 'idle'}
            word={jobsLeft > 0 ? `${jobsLeft} scheduled` : 'all success'}
          >
            {JOBS} jobs
          </Token>
        </Place>
      </Scene>
    </div>
  )
}

function Night({ mode, still }: { mode: Mode; still: boolean }) {
  const machine = useMemo(() => nightMachine(mode), [mode])
  const sim = useSim(machine)
  const { s } = sim.state
  const rows = Array.from({ length: SLOTS }, (_, i) => ({
    name: `slot ${i + 1}`,
    cells: s.hours.map((h) => {
      const holder = h.slots[i]
      if (!holder) return { text: '–', say: 'free' }
      return holder === 'job'
        ? { text: 'job', state: 'active' as const }
        : { text: holder, say: `sensor ${holder} waits`, state: 'waiting' as const }
    }),
  }))
  if (mode === 'deferrable')
    rows.push({
      name: 'triggerer',
      cells: s.hours.map((h) => ({ text: String(h.watched), say: `${h.watched} waits` })),
    })
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="One of the three sensors"
            lines={code(mode)}
            current={codeLines(s, sim.event)}
          />
          <div className="readouts">
            <Readout value={`${s.jobsDone} of ${JOBS}`} label="jobs done" />
            <Readout
              value={`${heldHours(s)} h`}
              label="slot time spent asleep"
              tone={heldHours(s) > 0 ? 'bad' : 'good'}
            />
            <Readout value={String(s.starts)} label="sensor starts on a worker" />
          </div>
          <p className="viz__note">
            Example: every job takes one hour, and the sensors check once an hour. A check takes
            seconds, so it is not drawn as a used hour.
          </p>
        </>
      }
    >
      <NightScene mode={mode} s={s} still={still} />
      <SlotGrid
        caption="Who held each slot, hour by hour"
        corner="from"
        columns={COLUMNS}
        rows={rows}
      />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          { label: 'File C never comes', event: { type: 'lose' } },
          s.triggerer
            ? { label: 'Stop the triggerer', event: { type: 'stopTriggerer' } }
            : { label: 'Start the triggerer', event: { type: 'startTriggerer' } },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/06-sensors-and-assets.

/** Step 1: a poking sensor sleeps inside its slot. */
export function AirflowPokeSlot() {
  const sim = useSim(pokeMachine)
  const s = sim.state
  return (
    <VisualFrame id="airflow-poke-slot">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="SFTP folder" kind="store">
                {s.landed && (
                  <Token id="file" state="new" word="there">
                    stock.csv
                  </Token>
                )}
              </Place>
              <Place name="Worker" kind="process" word="2 slots" stack>
                <Token
                  id="slot-1"
                  rev={s.minutes}
                  state={s.done ? 'idle' : 'waiting'}
                  word={s.done ? 'free' : `asleep, held ${s.minutes} min`}
                >
                  1: {s.done ? 'empty' : 'wait_for_stock'}
                </Token>
                <Token id="slot-2" state="active" word="works">
                  2: load_orders
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<PokeState, PokeEvent>
            sim={sim}
            label="Let time pass"
            actions={[
              { label: '60 seconds pass', event: 'minute' },
              { label: 'The file lands', event: 'land' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const PARK_MODES = [
  { value: 'reschedule', label: 'mode="reschedule"' },
  { value: 'deferrable', label: 'deferrable=True' },
] as const

/** Step 2: the wait moves out of the worker, to the database or to the triggerer. */
export function AirflowSlotRelease() {
  const [mode, setMode] = useState<ParkMode>('reschedule')
  return (
    <VisualFrame id="airflow-slot-release">
      {({ reducedMotion }) => (
        <>
          <Choice label="The sensor uses" options={PARK_MODES} value={mode} onChange={setMode} />
          <Park key={mode} mode={mode} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Park({ mode, still }: { mode: ParkMode; still: boolean }) {
  const machine = useMemo(() => parkMachine(mode), [mode])
  const sim = useSim(machine)
  const s = sim.state
  const reschedule = mode === 'reschedule'
  const parked = s.where === 'parked'
  const state =
    s.where === 'done'
      ? 'success'
      : s.where === 'worker'
        ? 'running'
        : reschedule
          ? 'up_for_reschedule'
          : 'deferred'
  return (
    <>
      <div className="scene-small">
        <Scene still={still}>
          <Place name="Worker" kind="process" empty="slot free">
            {s.where === 'worker' && (
              <Token id="sensor" rev={s.starts} state="active" word="checks">
                sensor
              </Token>
            )}
          </Place>
          <Place name="Metadata database" kind="store" stack>
            <Token id="row" rev={state} state={parked ? 'waiting' : 'idle'} word={state}>
              sensor
            </Token>
            {parked && reschedule && (
              <Token id="when" from="sensor" state="waiting" word="in 5 min">
                next check
              </Token>
            )}
          </Place>
          {!reschedule && (
            <Place name="Triggerer" kind="process" word="up" empty="no waits">
              {parked && (
                <Token id="trigger" from="sensor" state="waiting" word="watching">
                  the file
                </Token>
              )}
            </Place>
          )}
        </Scene>
      </div>
      <MiniSim<ParkState, ParkEvent>
        sim={sim}
        label="What happens next"
        actions={[
          { label: reschedule ? 'Give the slot back' : 'Defer the task', event: 'park' },
          { label: 'The file lands', event: 'land' },
          { label: reschedule ? '5 minutes are over' : 'The trigger fires', event: 'wake' },
        ]}
      />
    </>
  )
}

/** Step 3: a run starts when every asset has a new event. */
export function AirflowAssetEvents() {
  const sim = useSim(assetMachine)
  const s = sim.state
  return (
    <VisualFrame id="airflow-asset-events">
      {({ reducedMotion }) => (
        <>
          <CodePanel label="The consumer" lines={ASSET_CODE} current={0} />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Asset events waiting" kind="store" stack empty="none">
                {(['clicks', 'refunds'] as const).flatMap((asset) =>
                  Array.from({ length: s[asset] }, (_, i) => (
                    <Token key={`${asset}-${i}`} id={`${asset}-${i}`} state="waiting" word="waits">
                      {asset}
                    </Token>
                  )),
                )}
              </Place>
              <Place name="Runs of conversion_report" stack empty="no run yet">
                {s.runs.map((r, i) => (
                  <Token
                    key={i}
                    id={`run-${i}`}
                    {...(i === s.runs.length - 1 && { state: 'new', word: 'started' })}
                  >
                    Run {i + 1}: {r.clicks} × clicks, {r.refunds} × refunds
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<AssetState, AssetEvent>
            sim={sim}
            label="A producing task ends"
            actions={[
              { label: 'load_clicks succeeds', event: 'clicks' },
              { label: 'load_refunds succeeds', event: 'refunds' },
              { label: 'load_clicks fails', event: 'fail' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
