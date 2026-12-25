import { useState } from 'react'

import { Say } from './dbx-parts'
import { TimelineRow, Timeline } from './airflow-parts'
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
  duration,
  focusLine,
  jobValue,
  MACHINE,
  OVERRIDE,
  OWN,
  TIMEOUT,
  WARNING,
  type Limits,
  type RunState,
  type Settings,
  type Work,
} from './models/job-params-timeouts'
import {
  REFS,
  runId,
  VALUES,
  type RefEvent,
  type RefState,
  type ValueEvent,
  type ValueState,
} from './models/job-params-views'
import { PredictOnce } from './predict-once'

function RunScene({ s, still }: { s: RunState; still: boolean }) {
  const started = s.stage !== 'ready'
  const pushed = started && s.stage !== 'resolved'
  const report =
    s.load === 'succeeded' ? 'runs' : s.load === 'timed out' ? 'upstream failed' : 'waiting'
  return (
    <Scene still={still}>
      <Place name="Job run" kind="store" stack>
        <Token
          id="job-param"
          rev={started ? jobValue(s) : 'ref'}
          word={started ? (s.override ? 'from Run now' : 'filled in') : 'default'}
        >
          run_date = {started ? jobValue(s) : '{{job.start_time.iso_date}}'}
        </Token>
      </Place>
      <Place
        name="Task load"
        kind="process"
        stack
        {...(s.load === 'timed out'
          ? { state: 'failed' as const, word: 'Timed Out' }
          : s.load === 'running'
            ? {
                state: 'active' as const,
                word: s.stage === 'stuck' ? 'still running' : 'running',
              }
            : { word: s.load })}
      >
        {s.own && (
          <Token id="own" state={pushed ? 'stale' : 'idle'} word={pushed ? 'not used' : 'task'}>
            run_date = {OWN}
          </Token>
        )}
        <Token
          id="widget"
          from="job-param"
          rev={pushed ? jobValue(s) : ''}
          {...(pushed ? { state: 'new' as const, word: 'widget' } : {})}
        >
          {pushed ? `widgets.get("run_date") → ${jobValue(s)}` : 'no value yet'}
        </Token>
      </Place>
      <Place name="Task report" kind="process">
        <Token
          id="report"
          rev={report}
          state={report === 'runs' ? 'active' : report === 'upstream failed' ? 'failed' : 'idle'}
          word={report}
        >
          after load
        </Token>
      </Place>
      <Place name="On-call inbox" stack empty="no email">
        {s.mail.map((m, i) => (
          <Token key={m} id={`mail-${i}`} from="widget" state="new" word="email">
            {m}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function JobParamsTimeouts() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const set = (change: Partial<Settings>) =>
    sim.send({
      type: 'set',
      override: s.override,
      own: s.own,
      limits: s.limits,
      work: s.work,
      ...change,
    })
  const hours = Math.min(s.minute / 60, 6)
  return (
    <VisualFrame id="job-params-timeouts">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Started with"
              options={[
                { value: 'now', label: 'Run now' },
                { value: 'other', label: `run_date=${OVERRIDE}` },
              ]}
              value={s.override ? 'other' : 'now'}
              onChange={(v) => set({ override: v === 'other' })}
            />
            <Toggle
              label="load has its own run_date"
              pressed={s.own}
              onChange={(own) => set({ own })}
            />
            <Choice<Limits>
              label="Limits on load"
              options={[
                { value: 'none', label: 'none' },
                { value: 'warn', label: `warn at ${duration(WARNING)}` },
                { value: 'both', label: `warn, stop at ${duration(TIMEOUT)}` },
              ]}
              value={s.limits}
              onChange={(limits) => set({ limits })}
            />
            <Choice
              label="The query needs"
              options={[
                { value: '40', label: '40 min' },
                { value: '100', label: '100 min' },
                { value: '300', label: '5 h' },
                { value: 'hangs', label: 'forever' },
              ]}
              value={String(s.work)}
              onChange={(v) => set({ work: (v === 'hangs' ? v : Number(v)) as Work })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="Job settings" lines={code(s)} current={focusLine(s)} />
                <div className="readouts">
                  <Readout
                    value={s.stage === 'ready' ? '…' : duration(s.minute)}
                    label="since the run started"
                  />
                  <Readout
                    value={String(s.mail.length)}
                    label="emails sent"
                    tone={s.stage === 'stuck' && s.mail.length === 0 ? 'bad' : 'neutral'}
                  />
                </div>
              </>
            }
          >
            <RunScene s={s} still={reducedMotion} />
            <Timeline
              label="How long load has run"
              ticks={['0 h', '1 h', '2 h', '3 h', '4 h', '5 h']}
            >
              <TimelineRow
                columns={6}
                name="load"
                word={s.load}
                spans={[
                  {
                    from: 0,
                    to: hours,
                    state:
                      s.load === 'timed out' ? 'failed' : s.load === 'running' ? 'active' : 'idle',
                  },
                ]}
                marks={
                  s.limits === 'none'
                    ? []
                    : s.limits === 'warn'
                      ? [WARNING / 60]
                      : [WARNING / 60, TIMEOUT / 60]
                }
              >
                {s.limits === 'none'
                  ? 'no marks: nothing watches the time'
                  : `marks: warning ${duration(WARNING)}${s.limits === 'both' ? `, timeout ${duration(TIMEOUT)}` : ''}`}
              </TimelineRow>
            </Timeline>
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'The query hangs', event: { type: 'hang' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: one job parameter reaches every task and beats a task's own value. */
export function ParamsPushDown() {
  const [run, setRun] = useState<'EUR' | 'USD'>('EUR')
  const [own, setOwn] = useState(false)
  return (
    <VisualFrame id="params-push-down">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Start the run"
              options={[
                { value: 'EUR', label: 'Run now' },
                { value: 'USD', label: 'with currency=USD' },
              ]}
              value={run}
              onChange={setRun}
            />
            <Toggle label="export sets currency=GBP" pressed={own} onChange={setOwn} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Job parameter" kind="store">
              <Token id="param" rev={run}>
                currency = {run}
              </Token>
            </Place>
            <Place name="Task convert" kind="process">
              <Token id="convert" from="param" rev={run} word="pushed down">
                currency = {run}
              </Token>
            </Place>
            <Place name="Task export" kind="process" stack>
              {own && (
                <Token id="own" state="stale" word="not used">
                  currency = GBP
                </Token>
              )}
              <Token id="export" from="param" rev={run} word="pushed down">
                currency = {run}
              </Token>
            </Place>
          </Scene>
          <Say>
            {own
              ? `export has the same key as the job parameter. The job parameter wins: ${run}.`
              : run === 'USD'
                ? 'USD holds for this run only. The default on the job is still EUR.'
                : 'Neither task declares currency, and both receive it.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the same text, filled in anew for each run. */
export function DynamicRefs() {
  const sim = useSim(REFS)
  const { runs, attempt } = sim.state
  const rows: [string, string, string][] = [
    ['job', '{{job.id}}', '7001'],
    ['run', '{{job.run_id}}', String(runId(runs))],
    ['name', '{{job.name}}', 'orders_daily'],
    ['try', '{{task.execution_count}}', String(attempt)],
  ]
  return (
    <VisualFrame id="dynamic-refs">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Task parameters you wrote" stack>
                {rows.map(([key, ref]) => (
                  <Token key={key} id={`ref-${key}`}>
                    {key} = {ref}
                  </Token>
                ))}
              </Place>
              <Place name="What the task receives" kind="process" stack>
                {rows.map(([key, , value]) => (
                  <Token key={key} id={`got-${key}`} from={`ref-${key}`} rev={value}>
                    {key} = {value}
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<RefState, RefEvent>
            sim={sim}
            label="Then"
            actions={[
              { label: 'Start a new run', event: { type: 'run' } },
              { label: 'Repair this run', event: { type: 'repair' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a small result goes from one task to a later one. */
export function TaskValuesFlow() {
  const sim = useSim(VALUES)
  const { stored, read } = sim.state
  return (
    <VisualFrame id="task-values-flow">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Task load_files" kind="process">
                <Token id="set" state={stored ? 'idle' : 'active'} word="">
                  set(key="max_id", value=90214)
                </Token>
              </Place>
              <Place name="Task values of this run" kind="store" empty="nothing yet">
                {stored && (
                  <Token id="value" from="set" state="new" word="JSON">
                    load_files.max_id = 90214
                  </Token>
                )}
              </Place>
              <Place name="Task merge_new" kind="process" empty="not started">
                {read && (
                  <Token id="got" from="value" state="new" word="received">
                    max_id = 90214
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<ValueState, ValueEvent>
            sim={sim}
            label="Run"
            actions={[
              { label: 'load_files sets the value', event: { type: 'set' } },
              { label: 'merge_new gets it', event: { type: 'get' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a warning speaks, a timeout stops. */
export function TimeoutOrWarning() {
  const [minutes, setMinutes] = useState(12)
  const warned = minutes > 20
  const stopped = minutes > 30
  return (
    <VisualFrame id="timeout-or-warning">
      {() => (
        <>
          <Slider
            label="The task needs"
            min={5}
            max={45}
            value={minutes}
            onChange={setMinutes}
            format={duration}
          />
          <Timeline
            label="Warning at 20 min, timeout at 30 min"
            ticks={['0', '10', '20', '30', '40']}
          >
            <TimelineRow
              columns={5}
              name="task"
              word={stopped ? 'Timed Out' : 'Succeeded'}
              spans={[
                { from: 0, to: Math.min(minutes, 30) / 10, state: stopped ? 'failed' : 'active' },
              ]}
              marks={[2, 3]}
            >
              {stopped ? 'stopped at 30 min' : `finished after ${minutes} min`}
            </TimelineRow>
          </Timeline>
          <Say>
            {stopped
              ? 'Two emails: the warning at 20 minutes, then a failure when the timeout stopped the task.'
              : warned
                ? 'One email at 20 minutes. The task still finishes and succeeds.'
                : 'No email: the task finishes before the warning.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
