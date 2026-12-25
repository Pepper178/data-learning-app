import { useState } from 'react'

import { TaskGraph, Timeline, TimelineRow } from './airflow-parts'
import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { SQL_FILE, STATEMENTS, WORK, type SqlState, type Work } from './models/job-dag-views'
import {
  active,
  code,
  depsOf,
  MACHINE,
  plan,
  status,
  TASKS,
  total,
  type Compute,
  type DagState,
  type Shape,
  type Status,
  type TaskId,
} from './models/lakeflow-job-dag'
import { PredictOnce } from './predict-once'

const LOOK: Record<Status, PartState> = {
  blocked: 'idle',
  starting: 'waiting',
  running: 'active',
  succeeded: 'new',
  failed: 'failed',
  'upstream failed': 'stale',
}

const WORDS: Record<Status, string> = {
  blocked: 'blocked',
  starting: 'compute starting',
  running: 'running',
  succeeded: 'succeeded',
  failed: 'failed',
  'upstream failed': 'upstream failed',
}

function Graph({ s }: { s: DagState }) {
  const deps = depsOf(s.shape)
  const node = (id: TaskId) => ({
    id,
    state: LOOK[status(s, id)],
    word: WORDS[status(s, id)],
    detail: TASKS.find((t) => t.id === id)?.kind ?? '',
  })
  const layers: TaskId[][] =
    s.shape === 'side'
      ? [['ingest'], ['clean'], ['daily_kpis', 'checks'], ['refresh_dash']]
      : [['ingest'], ['clean'], ['checks'], ['daily_kpis'], ['refresh_dash']]
  return (
    <TaskGraph
      layers={layers.map((l) => l.map(node))}
      edges={TASKS.flatMap((t) => deps[t.id].map((d) => [d, t.id] as const))}
    />
  )
}

const TICKS = ['0', '5', '10', '15', '20', '25', '30', '35']

function RunTimes({ s }: { s: DagState }) {
  const times = plan(s)
  const columns = TICKS.length
  return (
    <Timeline label="Minutes since the run started" ticks={TICKS} now={s.t / 5} nowLabel="now">
      {TASKS.map((t) => {
        const p = times[t.id]
        const now = status(s, t.id)
        const upTo = Math.min(p.end, s.t)
        const work = p.start + p.setup
        return (
          <TimelineRow
            key={t.id}
            columns={columns}
            name={t.id}
            word={WORDS[now]}
            spans={
              p.skipped
                ? []
                : [
                    ...(p.setup > 0 && upTo > p.start
                      ? [
                          {
                            from: p.start / 5,
                            to: Math.min(work, upTo) / 5,
                            state: 'waiting' as const,
                          },
                        ]
                      : []),
                    ...(upTo > work ? [{ from: work / 5, to: upTo / 5, state: LOOK[now] }] : []),
                  ]
            }
          />
        )
      })}
    </Timeline>
  )
}

export default function LakeflowJobDag() {
  const sim = useSim(MACHINE, 2000)
  const { s } = sim.state
  const running = active(s)
  return (
    <VisualFrame id="lakeflow-job-dag">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice<Shape>
              label="daily_kpis depends on"
              options={[
                { value: 'side', label: 'clean' },
                { value: 'chain', label: 'checks' },
              ]}
              value={s.shape}
              onChange={(shape) => sim.send({ type: 'set', shape, compute: s.compute })}
            />
            <Choice<Compute>
              label="Compute for notebook and script"
              options={[
                { value: 'serverless', label: 'serverless' },
                { value: 'shared', label: 'one job cluster' },
                { value: 'each', label: 'one per task' },
              ]}
              value={s.compute}
              onChange={(compute) => sim.send({ type: 'set', shape: s.shape, compute })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="Job YAML (excerpt)" lines={code(s.shape)} />
                <div className="readouts">
                  <Readout value={`${s.t} min`} label="since the run started" />
                  <Readout value={String(running.length)} label="tasks active now" />
                  <Readout value={`${total(s)} min`} label="for the whole run" />
                </div>
                <p className="viz__note">
                  Example times. Compute starts in 1 minute on serverless and 5 on a job cluster.
                  daily_kpis runs on a SQL warehouse that is already up.
                </p>
              </>
            }
          >
            <Scene still={reducedMotion}>
              <Graph s={s} />
            </Scene>
            <RunTimes s={s} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[
                {
                  label: running[0] ? `${running[0]} fails` : 'A running task fails',
                  event: { type: 'fail' },
                },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the piece of work picks the task type. */
export function JobTaskTypes() {
  const [work, setWork] = useState<Work>('script')
  const w = WORK[work]
  return (
    <VisualFrame id="job-task-types">
      {() => (
        <>
          <Choice<Work>
            label="The step has to run"
            options={(Object.keys(WORK) as Work[]).map((value) => ({
              value,
              label: WORK[value].label,
            }))}
            value={work}
            onChange={setWork}
          />
          <CodePanel
            label={`${w.type} task`}
            lines={['- task_key: my_step', ...w.yaml.map((l) => `  ${l}`)]}
          />
          <Say>
            Task type: {w.type}. {w.note}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: moving one edge changes what may run together. */
export function JobDependsOn() {
  const [on, setOn] = useState<'validate' | 'extract'>('validate')
  const chain = on === 'validate'
  const extract = { id: 'extract', state: 'new' as const, word: 'succeeded' }
  const validate = { id: 'validate', state: 'active' as const, word: 'running' }
  const publish = chain
    ? { id: 'publish', state: 'waiting' as const, word: 'blocked' }
    : { id: 'publish', state: 'active' as const, word: 'running' }
  return (
    <VisualFrame id="job-depends-on">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="publish depends on"
            options={[
              { value: 'validate', label: 'validate' },
              { value: 'extract', label: 'extract' },
            ]}
            value={on}
            onChange={setOn}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <TaskGraph
                layers={
                  chain ? [[extract], [validate], [publish]] : [[extract], [validate, publish]]
                }
                edges={[
                  ['extract', 'validate'],
                  [on, 'publish'],
                ]}
              />
            </Scene>
          </div>
          <Say>
            {chain
              ? 'extract has finished. publish still waits, because it needs validate.'
              : 'extract has finished, so both start. Nothing now makes publish wait for the validation.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a .sql file on a warehouse, statement by statement. */
export function SqlTaskRun() {
  const sim = useSim(SQL_FILE)
  const { done } = sim.state
  return (
    <VisualFrame id="sql-task-run">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="daily_kpis.sql" kind="store" stack>
                {STATEMENTS.map((line, i) => (
                  <Token
                    key={line}
                    id={`sql-${i}`}
                    state={i < done ? 'new' : i === done ? 'active' : 'idle'}
                    word={i < done ? 'done' : i === done ? 'next' : ''}
                  >
                    {line};
                  </Token>
                ))}
              </Place>
              <Place
                name="SQL warehouse"
                kind="process"
                word={done === 0 ? 'ready' : `ran ${done} of ${STATEMENTS.length}`}
              >
                <Token id="warehouse" rev={done}>
                  serverless or pro
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<SqlState, { type: 'next' }>
            sim={sim}
            label="Task"
            actions={[{ label: 'Run the next statement', event: { type: 'next' } }]}
          />
        </>
      )}
    </VisualFrame>
  )
}
