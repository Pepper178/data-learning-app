import { useMemo, useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { PredictOnce } from './predict-once'

import {
  at2,
  BACKFILL,
  CLOCK,
  code,
  codeLines,
  dayName,
  LAST_DAY,
  loaded,
  nextRun,
  ORDERS,
  rowsOf,
  scheduleMachine,
  type Run,
  type ScheduleConfig,
  type ScheduleState,
  type Timetable,
} from './models/airflow-data-intervals'
import {
  backfillCommand,
  BEHAVIOR_NOTE,
  CRON_HOUR,
  DATES,
  hhmm,
  intervalOf,
  LENGTHS,
  night,
  nightNote,
  NIGHTS,
  rendered,
  reruns,
  scheduleNote,
  STARTS,
  TEMPLATE,
  type Behavior,
  type Length,
  type Night,
  type Start,
  type Zone,
} from './models/airflow-schedule-views'

const TIMETABLES = [
  { value: 'cron-interval', label: 'Cron + interval' },
  { value: 'cron', label: 'Cron string' },
  { value: 'data-interval', label: 'Data interval' },
] as const

const TICKS = Array.from({ length: LAST_DAY + 1 }, (_, d) => (d === 0 ? '30' : String(d)))

export default function AirflowDataIntervals() {
  const [timetable, setTimetable] = useState<Timetable>('cron-interval')
  const [catchup, setCatchup] = useState(false)
  const config = useMemo(() => ({ timetable, catchup }), [timetable, catchup])
  return (
    <VisualFrame id="airflow-data-intervals">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Timetable"
              options={TIMETABLES}
              value={timetable}
              onChange={setTimetable}
            />
            <Toggle label="catchup" pressed={catchup} onChange={setCatchup} />
          </div>
          <Schedule key={`${timetable} ${catchup}`} config={config} />
        </>
      )}
    </VisualFrame>
  )
}

function facts(c: ScheduleConfig, s: ScheduleState): Fact[] {
  const last = s.runs.at(-1)
  return [
    { name: 'Now', value: `${dayName(s.day)} 09:00` },
    { name: 'Next run', value: s.paused ? 'paused' : at2(nextRun(c, s).planned) },
    { name: 'logical_date', value: last ? at2(last.start) : '–' },
    { name: 'data_interval_start', value: last ? at2(last.start) : '–' },
    { name: 'data_interval_end', value: last ? at2(last.end) : '–' },
  ]
}

function RunRow({ run }: { run: Run }) {
  const empty = run.start === run.end
  const late = run.created !== run.planned
  return (
    <TimelineRow
      columns={TICKS.length}
      name={`${run.kind === 'backfill' ? 'Backfill' : 'Run'} of ${at2(run.planned)}`}
      word={run.done ? 'success' : '… queued'}
      spans={empty ? [] : [{ ...spanOf(run), state: run.done ? 'idle' : 'waiting' }]}
      marks={[run.created]}
    >
      {late && `Started ${dayName(Math.floor(run.created))} 09:00. `}
      {empty
        ? 'Covers no time: start = end.'
        : `Covers ${dayName(run.start)} to ${dayName(run.end)}, 02:00 to 02:00.`}
      {run.done && ` Loaded ${rowsOf(run)} orders.`}
    </TimelineRow>
  )
}

const spanOf = (run: Run) => ({ from: run.start, to: run.end })

function Schedule({ config }: { config: ScheduleConfig }) {
  const machine = useMemo(() => scheduleMachine(config), [config])
  const sim = useSim(machine)
  const { s } = sim.state
  const have = loaded(s)
  // The first run of the data-interval timetable covers 1 December, not the day before it.
  const days = config.timetable === 'data-interval' ? s.day - 1 : s.day
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Arguments of the DAG orders_daily"
            lines={code(config)}
            current={codeLines(config, sim.event)}
          />
          <Inspector
            label="The schedule, and the last run created"
            facts={facts(config, s)}
            before={sim.before && facts(config, sim.before.s)}
          />
          <CodePanel
            label="The backfill"
            lines={BACKFILL}
            current={sim.event?.type === 'backfill' ? [0, 1, 2, 3] : []}
          />
          <p className="viz__note">
            All times are UTC. Dates and order counts are examples. A date in the command means
            00:00, so the range ends before 4 Dec 02:00.
          </p>
        </>
      }
    >
      <Timeline
        label="Runs in December · columns start at 02:00"
        ticks={TICKS}
        now={s.day + CLOCK}
        nowLabel={`now, ${dayName(s.day)} 09:00. Bar: the data interval. Pointer: when the run started.`}
      >
        {s.runs.length === 0 && (
          <TimelineRow columns={TICKS.length} name="No runs yet" word="paused" spans={[]} />
        )}
        {[...s.runs]
          .sort((a, b) => a.start - b.start)
          .map((run) => (
            <RunRow key={run.start} run={run} />
          ))}
        <TimelineRow
          columns={TICKS.length}
          name="Table orders_daily holds"
          word={have.length === 0 ? 'nothing' : `${have.length} of ${days} days`}
          spans={have.map((d) => ({ from: d, to: d + 1, state: 'active' }))}
        >
          {have.length > 0 && `${have.reduce((sum, d) => sum + (ORDERS[d] ?? 0), 0)} orders`}
        </TimelineRow>
      </Timeline>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Do it yourself"
        actions={[
          s.paused
            ? { label: 'Unpause the DAG', event: { type: 'unpause' } }
            : { label: 'Pause the DAG', event: { type: 'pause' } },
          { label: 'A day passes', event: { type: 'day' } },
          { label: 'Backfill 1 to 4 Dec', event: { type: 'backfill' } },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/02-data-intervals.

const options = <T extends string>(from: Record<T, string | { label: string }>) =>
  (Object.keys(from) as T[]).map((value) => {
    const v = from[value]
    return { value, label: typeof v === 'string' ? v : v.label }
  })

const START_OPTIONS = options<Start>(STARTS)

/** Step 1: the interval belongs to the run, not to the clock. */
export function AirflowRunInterval() {
  const [start, setStart] = useState<Start>('time')
  return (
    <VisualFrame id="airflow-run-interval">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="When does the task of this hourly run start?"
            options={START_OPTIONS}
            value={start}
            onChange={setStart}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Run in the database" kind="store" stack>
                <Token id="from">data_interval_start: 5 Dec 10:00</Token>
                <Token id="to">data_interval_end: 5 Dec 11:00</Token>
              </Place>
              <Place name="Worker" kind="process" state="active" word="runs the task">
                <Token id="started" rev={start}>
                  started {STARTS[start].started}
                </Token>
              </Place>
            </Scene>
          </div>
          <CodePanel label="In the DAG file" lines={TEMPLATE} />
          <CodePanel label="What the worker sends to Postgres" lines={rendered()} />
          <p className="stepper__caption" aria-live="polite">
            Started {STARTS[start].started}: the query is the same, so the run loads the page views
            of 10:00 to 11:00.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LENGTH_OPTIONS = options<Length>(LENGTHS)
const SIX_HOURS = ['06:00', '12:00', '18:00', '00:00', '06:00'] as const

/** Step 2: interval= moves the start of the window back from the run. */
export function AirflowTriggerInterval() {
  const [length, setLength] = useState<Length>('6')
  const start = intervalOf(length)
  return (
    <VisualFrame id="airflow-trigger-interval">
      {() => (
        <>
          <Choice
            label={'CronTriggerTimetable("0 6 * * *", …, interval=?)'}
            options={LENGTH_OPTIONS}
            value={length}
            onChange={setLength}
          />
          <Timeline label="4 December 06:00 to 5 December" ticks={SIX_HOURS}>
            <TimelineRow
              columns={SIX_HOURS.length}
              name="Run at 5 Dec 06:00"
              word={`covers ${LENGTHS[length]}`}
              spans={[{ from: 4 - Number(length) / 6, to: 4, state: 'active' }]}
              marks={[4]}
            />
          </Timeline>
          <Inspector
            label="Values the tasks can read"
            facts={[
              { name: 'data_interval_start', value: start },
              { name: 'data_interval_end', value: '5 Dec 06:00' },
              { name: 'logical_date', value: start },
            ]}
          />
          <p className="stepper__caption" aria-live="polite">
            The run still starts at 06:00. Its window opens at {start}, and the logical date moves
            with that start.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const NIGHT_OPTIONS = options<Night>(NIGHTS)
const ZONES = [
  { value: 'Europe/Paris', label: 'Europe/Paris' },
  { value: 'UTC', label: 'UTC' },
] as const

/** Step 3: the same cron line on the nights when the clocks change. */
export function AirflowClockChange() {
  const [which, setWhich] = useState<Night>('normal')
  const [zone, setZone] = useState<Zone>('Europe/Paris')
  return (
    <VisualFrame id="airflow-clock-change">
      {() => (
        <>
          <div className="controls">
            <Choice label="Night" options={NIGHT_OPTIONS} value={which} onChange={setWhich} />
            <Choice label="timezone=" options={ZONES} value={zone} onChange={setZone} />
          </div>
          <table className="table">
            <caption className="viz__stage">Schedule 30 2 * * * in {zone}</caption>
            <thead>
              <tr>
                <th scope="col">Clock in UTC</th>
                <th scope="col">Clock in Paris</th>
                <th scope="col">Run</th>
              </tr>
            </thead>
            <tbody>
              {night(which, zone).map((m) => (
                <tr key={m.utc}>
                  <td>{m.utc}</td>
                  <td>{m.paris}</td>
                  <td>{m.runs ? <strong>▶ starts</strong> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="stepper__caption" aria-live="polite">
            {nightNote(which, zone)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const BEHAVIORS = [
  { value: 'none', label: 'none' },
  { value: 'failed', label: 'failed' },
  { value: 'completed', label: 'completed' },
] as const

/** Step 4: --reprocess-behavior decides which dates get a new run. */
export function AirflowBackfillBehavior() {
  const [behavior, setBehavior] = useState<Behavior>('none')
  return (
    <VisualFrame id="airflow-backfill-behavior">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="--reprocess-behavior"
            options={BEHAVIORS}
            value={behavior}
            onChange={setBehavior}
          />
          <Scene still={reducedMotion}>
            <Place name="Runs of inventory_daily" kind="store" stack>
              {DATES.map(({ date, run }) => {
                const again = reruns(behavior, run)
                return (
                  <Token
                    key={date}
                    id={date}
                    rev={String(again)}
                    state={again ? 'new' : run === 'failed' ? 'failed' : 'idle'}
                    word={
                      again
                        ? run === 'no run'
                          ? 'gets a new run'
                          : 'is cleared, runs again'
                        : run === 'failed'
                          ? 'stays failed'
                          : 'left alone'
                    }
                  >
                    {date}: {run}
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <CodePanel label="The command" lines={backfillCommand(behavior)} current={4} />
          <p className="stepper__caption" aria-live="polite">
            {BEHAVIOR_NOTE[behavior]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const NIGHT_HOURS = ['01:00', '02:00', '03:00', '04:00'] as const

/** Step 5: a clock guesses when data is ready; an asset event knows. */
export function AirflowScheduleGuess() {
  const [half, setHalf] = useState(3)
  const ready = half / 2
  const early = ready > CRON_HOUR
  return (
    <VisualFrame id="airflow-schedule-guess">
      {() => (
        <>
          <Slider
            label="Tonight the inventory export is ready at"
            min={3}
            max={8}
            value={half}
            onChange={setHalf}
            format={(v) => hhmm(v / 2)}
          />
          <Timeline label="Tonight" ticks={NIGHT_HOURS}>
            <TimelineRow
              columns={4}
              name="Export task writes the file"
              word={`until ${hhmm(ready)}`}
              spans={[{ from: 0, to: ready - 1, state: 'active' }]}
            />
            <TimelineRow
              columns={4}
              name="Load on cron 0 2 * * *"
              word={early ? '✕ too early' : 'finished file'}
              spans={[{ from: 1, to: 1.5, state: early ? 'failed' : 'idle' }]}
              marks={[1]}
            />
            <TimelineRow
              columns={4}
              name="Load on the asset"
              word="finished file"
              spans={[{ from: ready - 1, to: ready - 0.5 }]}
              marks={[ready - 1]}
            />
          </Timeline>
          <p className="stepper__caption" aria-live="polite">
            {scheduleNote(ready)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
