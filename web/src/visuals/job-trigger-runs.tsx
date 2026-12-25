import { useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  emptyRuns,
  HOUR,
  landed,
  MACHINE,
  started,
  type Settings,
  type Source,
  type Trigger,
  type TriggerState,
} from './models/job-trigger-runs'
import {
  CONTINUOUS,
  CRONS,
  spaced,
  UPLOADS,
  type Cron,
  type Loop,
  type LoopEvent,
} from './models/job-trigger-views'
import { PredictOnce } from './predict-once'

const TICKS = ['0', '10', '20', '30', '40', '50']
const col = (minute: number) => minute / 10

function Hour({ s }: { s: TriggerState }) {
  const thing = s.source === 'files' ? 'files' : 'commits'
  const seen = s.arrivals.slice(0, landed(s))
  return (
    <Timeline label="One hour, in minutes" ticks={TICKS} now={col(s.t)} nowLabel="now">
      <TimelineRow
        columns={TICKS.length}
        name={thing}
        word={`${seen.length} landed`}
        spans={[]}
        marks={seen.map(col)}
      >
        {seen.length === 0 ? 'none yet' : `at minute ${seen.join(', ')}`}
      </TimelineRow>
      {s.runs.map((r, i) => {
        const end = r.start === null ? null : r.start + s.length
        const word =
          r.start === null ? 'queued' : end !== null && end <= s.t ? 'finished' : 'running'
        return (
          <TimelineRow
            key={i}
            columns={TICKS.length}
            name={`run ${i + 1}`}
            word={word}
            spans={[
              ...((r.start ?? s.t) > r.fired
                ? [{ from: col(r.fired), to: col(r.start ?? s.t), state: 'waiting' as const }]
                : []),
              ...(r.start !== null
                ? [
                    {
                      from: col(r.start),
                      to: col(Math.min(s.t, r.start + s.length)),
                      state: word === 'running' ? ('active' as const) : ('idle' as const),
                    },
                  ]
                : []),
            ]}
          >
            {r.start === null
              ? `waiting since minute ${r.fired}`
              : `from minute ${r.start}, took ${r.took} new`}
          </TimelineRow>
        )
      })}
    </Timeline>
  )
}

export default function JobTriggerRuns() {
  const sim = useSim(MACHINE, 1800)
  const { s } = sim.state
  const set = (change: Partial<Settings>) => sim.send({ type: 'set', ...s, ...change })
  const data = s.trigger === 'file' || s.trigger === 'table'
  return (
    <VisualFrame id="job-trigger-runs">
      {() => (
        <>
          <div className="controls">
            <Choice<Trigger>
              label="Trigger"
              options={[
                { value: 'schedule', label: 'every 15 min' },
                { value: 'file', label: 'file arrival' },
                { value: 'table', label: 'table update' },
                { value: 'continuous', label: 'continuous' },
              ]}
              value={s.trigger}
              onChange={(trigger) => set({ trigger })}
            />
            <Choice<Source>
              label="Data lands as"
              options={[
                { value: 'files', label: 'files in a volume' },
                { value: 'commits', label: 'table commits' },
              ]}
              value={s.source}
              onChange={(source) => set({ source })}
            />
            <Choice
              label="A run takes"
              options={[
                { value: '10', label: '10 min' },
                { value: '25', label: '25 min' },
              ]}
              value={String(s.length)}
              onChange={(v) => set({ length: v === '10' ? 10 : 25 })}
            />
            {s.trigger !== 'continuous' && (
              <Toggle label="Queueing" pressed={s.queue} onChange={(queue) => set({ queue })} />
            )}
            {data && (
              <Toggle
                label="Wait 5 quiet min"
                pressed={s.quiet === 5}
                onChange={(on) => set({ quiet: on ? 5 : 0 })}
              />
            )}
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="Job settings" lines={code(s)} />
                <div className="readouts">
                  <Readout value={String(started(s).length)} label="runs started" />
                  <Readout value={String(emptyRuns(s))} label="runs with nothing new" />
                  <Readout value={String(s.skipped.length)} label="runs skipped" />
                </div>
                {s.skipped.length > 0 && (
                  <p className="viz__note">Skipped at minute {s.skipped.join(', ')}.</p>
                )}
              </>
            }
          >
            <Hour s={s} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label={`At minute ${s.t} of ${HOUR}`}
              actions={[
                {
                  label: s.paused ? 'Unpause the trigger' : 'Pause the trigger',
                  event: { type: 'pause' },
                },
                {
                  label: s.source === 'files' ? 'Send one more file' : 'Send one more commit',
                  event: { type: 'land' },
                },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the six fields of a Quartz expression. */
export function QuartzFields() {
  const [id, setId] = useState<Cron>('four')
  const c = CRONS[id]
  const names = ['seconds', 'minutes', 'hours', 'day of month', 'month', 'day of week']
  return (
    <VisualFrame id="quartz-fields">
      {() => (
        <>
          <Choice<Cron>
            label="Schedule"
            options={(Object.keys(CRONS) as Cron[]).map((value) => ({
              value,
              label: CRONS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <CodePanel label="quartz_cron_expression" lines={[`"${c.fields.join(' ')}"`]} />
          <Rows
            head={['Field', 'Value', 'Means']}
            rows={names.map((name, i) => [name, c.fields[i] ?? '', c.means[i] ?? ''])}
          />
          <Say>Runs at {c.next}. A ? means the field is not set.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a minimum time between triggers spaces the runs out. */
export function MinTimeBetween() {
  const [gap, setGap] = useState(5)
  const runs = spaced(UPLOADS, gap)
  return (
    <VisualFrame id="min-time-between">
      {() => (
        <>
          <Slider
            label="Minimum time between triggers"
            min={1}
            max={20}
            value={gap}
            onChange={setGap}
            format={(v) => `${v} min`}
          />
          <Timeline label="Minutes" ticks={['0', '5', '10', '15', '20']}>
            <TimelineRow columns={5} name="files" spans={[]} marks={UPLOADS.map((m) => m / 5)}>
              land at {UPLOADS.join(', ')}
            </TimelineRow>
            <TimelineRow columns={5} name="runs" spans={[]} marks={runs.map((m) => m / 5)}>
              start at {runs.join(', ')}
            </TimelineRow>
          </Timeline>
          <Say>
            {runs.length} run{runs.length === 1 ? '' : 's'} start. A file that lands too soon waits
            for the gap to pass; it is not lost. Each run here is short.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: what the run-as identity must be allowed to read. */
export function TableTriggerGrants() {
  const [schema, setSchema] = useState(true)
  const [select, setSelect] = useState(false)
  const ok = schema && select
  return (
    <VisualFrame id="table-trigger-grants">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="GRANT USE SCHEMA" pressed={schema} onChange={setSchema} />
            <Toggle label="GRANT SELECT" pressed={select} onChange={setSelect} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="main.sales.stock" kind="store">
              <Token id="commit" state="new" word="new rows">
                a commit
              </Token>
            </Place>
            <Place name="Trigger" kind="process" word={ok ? 'evaluates' : 'evaluation error'}>
              <Token id="trigger" rev={String(ok)} state={ok ? 'active' : 'failed'} word="">
                run as sp_sales
              </Token>
            </Place>
            <Place name="Job runs" empty="no run">
              {ok && (
                <Token id="run" from="commit" state="new" word="started">
                  run 1
                </Token>
              )}
            </Place>
          </Scene>
          <Say>
            {ok
              ? 'With USE CATALOG, USE SCHEMA and SELECT, the trigger sees the commit.'
              : `The table did change, but sp_sales lacks ${[!schema && 'USE SCHEMA', !select && 'SELECT'].filter(Boolean).join(' and ')}. USE CATALOG is already granted.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: one run is always active. */
export function ContinuousRestarts() {
  const sim = useSim(CONTINUOUS)
  const { run, failures } = sim.state
  return (
    <VisualFrame id="continuous-restarts">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Continuous job" kind="process" word={`run ${run}`}>
                <Token
                  id="run"
                  rev={run}
                  state={failures > 0 ? 'waiting' : 'active'}
                  word={failures > 0 ? 'retrying' : 'running'}
                >
                  run {run} is the only active run
                </Token>
                <Token id="fails" rev={failures}>
                  failures in a row: {failures}
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<Loop, LoopEvent>
            sim={sim}
            label="Then"
            actions={[
              { label: 'The run ends', event: { type: 'end' } },
              { label: 'The run fails', event: { type: 'fail' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
