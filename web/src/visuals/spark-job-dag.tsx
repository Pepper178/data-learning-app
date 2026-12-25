import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { EXECUTORS, plural } from './models/spark-cluster'
import {
  CLUSTER,
  COUNTER_CODE,
  jobDone,
  jobMachine,
  LAUNCH_JOIN,
  LAUNCH_LOSS,
  lazyMachine,
  MAX_FAILURES,
  PART_MB,
  PARTS,
  prediction,
  program,
  QUERIES,
  resultMachine,
  retryMachine,
  stagesOf,
  tasksRun,
  type Counter,
  type LazyEvent,
  type LazyState,
  type Query,
  type ResultState,
  type RetryState,
} from './models/spark-job-dag'
import { Driver, Executors, LocalDisks, Output } from './spark-parts'

const PERSIST = [
  { value: 'no', label: 'As it is' },
  { value: 'yes', label: 'With totals.persist()' },
] as const

export default function SparkJobDag() {
  const [persist, setPersist] = useState<'no' | 'yes'>('no')
  return (
    <VisualFrame id="spark-job-dag">
      {({ reducedMotion }) => (
        <>
          <Choice label="job.py" options={PERSIST} value={persist} onChange={setPersist} />
          <Job key={persist} persist={persist === 'yes'} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Job({ persist, still }: { persist: boolean; still: boolean }) {
  const machine = useMemo(() => jobMachine(persist), [persist])
  const sim = useSim(machine)
  const s = sim.state
  const lines = program(persist)
  const start = (n: number) => lines.slice(0, n).reduce((sum, l) => sum + l.code.length, 0)
  const current = Array.from(
    { length: lines[s.line - 1]?.code.length ?? 0 },
    (_, i) => start(s.line - 1) + i,
  )
  const asked = (jobDone(s) && lines[s.line]?.action === 'write') || s.prediction !== undefined
  const parts = s.job && { config: CLUSTER, state: s.job }
  const idle = { config: CLUSTER, state: { ...jobIdle } }
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="job.py" lines={lines.flatMap((l) => l.code)} current={current} />
          <div className="readouts">
            <Readout value={String(s.jobs)} label="jobs, one per action" />
            <Readout value={String(tasksRun(s))} label="tasks started so far" />
          </div>
          <p className="viz__note">
            Example: 4 input partitions, 2 shuffle partitions, AQE off. With AQE on, the Spark UI
            shows each stage as a job of its own.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Place name="Plan, on the driver" kind="process" empty="no plan yet">
          {lines.slice(0, s.line).flatMap((l) =>
            l.plan
              ? [
                  <Token key={l.plan} id={l.plan}>
                    {l.plan}
                  </Token>,
                ]
              : [],
          )}
        </Place>
        <Place name="Stages of the job" kind="process" stack empty="no job: no action has run">
          {stagesOf(s).map((st) => (
            <Token
              key={st.name}
              id={st.name}
              rev={s.jobs}
              {...(st.running && { state: 'active' as const, word: 'runs' })}
            >
              <strong>{st.name}</strong>: {st.ops}
            </Token>
          ))}
        </Place>
        {parts ? (
          <>
            <Driver {...parts} name="Tasks that wait" />
            <Executors {...parts} />
            {!s.cached && <LocalDisks {...parts} />}
            <Output {...parts} />
          </>
        ) : (
          <Executors {...idle} />
        )}
      </Scene>
      <SimPlayer sim={sim} />
      {asked && (
        <Predict
          {...prediction(persist)}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.jobs === 2 && jobDone(s)}
        />
      )}
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          { label: 'Lose executor 2', event: LAUNCH_LOSS },
          { label: 'Start a new executor', event: LAUNCH_JOIN },
        ]}
      />
    </SimColumns>
  )
}

const jobIdle = { alive: EXECUTORS, tasks: [], files: [], planned: false, waves: 0 }

// Small views for the Learn steps.

/** Learn step 1: a count sends numbers to the driver, a collect sends every row. */
export function SparkRoles() {
  const sim = useSim(resultMachine)
  const { asked } = sim.state
  return (
    <VisualFrame id="spark-roles">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Driver, 2 GB of memory"
              kind="process"
              {...(asked === 'toPandas' && { state: 'failed' as const, word: 'out of memory' })}
            >
              <Token id="plan">the plan</Token>
              {asked &&
                PARTS.map((p) => (
                  <Token key={p} id={`result-${p}`} from={`part-${p}`}>
                    {asked === 'count' ? `count of p${p}` : `rows of p${p}, ${PART_MB} MB`}
                  </Token>
                ))}
            </Place>
            <div className="boxes">
              {EXECUTORS.map((name, e) => (
                <Place key={name} name={name} kind="process" stack>
                  {PARTS.filter((p) => p % 2 === e).map((p) => (
                    <Token key={p} id={`part-${p}`}>
                      <strong>task {p}</strong> · p{p}, {PART_MB} MB
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
            <Place name="Cluster manager" kind="process">
              <Token id="manager">started the 2 executors, sees no rows</Token>
            </Place>
          </Scene>
          <MiniSim<ResultState, 'count' | 'toPandas'>
            sim={sim}
            label="Call an action"
            actions={[
              { label: 'payments.count()', event: 'count' },
              { label: 'payments.toPandas()', event: 'toPandas' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the plan grows at once; errors in the data wait for the action. */
export function SparkLazyPlan() {
  const sim = useSim(lazyMachine)
  const { plan, result } = sim.state
  return (
    <VisualFrame id="spark-lazy-plan">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Plan, on the driver" kind="process">
              {plan.map((p) => (
                <Token key={p} id={p}>
                  {p}
                </Token>
              ))}
            </Place>
            <Place
              name="Executors"
              kind="process"
              empty="idle: no row was read"
              {...(result === 'error' && { state: 'failed' as const, word: 'task failed' })}
            >
              {result !== 'none' && (
                <Token id="run">
                  {result === 'rows'
                    ? 'read rows and run the plan'
                    : 'cast "n/a": CAST_INVALID_INPUT'}
                </Token>
              )}
            </Place>
          </Scene>
          <MiniSim<LazyState, LazyEvent>
            sim={sim}
            label="Call"
            actions={[
              { label: 'filter', event: 'filter' },
              { label: 'cast amount', event: 'cast' },
              { label: 'show()', event: 'show' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const QUERY_CHOICE = (Object.keys(QUERIES) as Query[]).map((value) => ({
  value,
  label: QUERIES[value].label,
}))

/** Learn step 3: count the shuffles, get the stages. */
export function SparkJobStages() {
  const [query, setQuery] = useState<Query>('group')
  const { stages, note } = QUERIES[query]
  const total = stages.reduce((n, s) => n + s.tasks, 0)
  return (
    <VisualFrame id="spark-job-stages">
      {() => (
        <>
          <Choice
            label="A query on 2 TB of orders"
            options={QUERY_CHOICE}
            value={query}
            onChange={setQuery}
          />
          <div className="scene">
            <Place name="Its stages" stack word={`${total.toLocaleString('en-US')} tasks`}>
              {stages.map((s, i) => (
                <Token key={i} id={`stage-${i}`} word={`${s.tasks.toLocaleString('en-US')} tasks`}>
                  <strong>Stage {i + 1}</strong>: {s.ops}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {note}
          </p>
          <p className="viz__note">
            Example: 128 MB per scan task, 20 GB of customers, 200 shuffle partitions, before AQE
            merges any.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: failed attempts are counted, and only the fourth one ends the job. */
export function SparkTaskRetry() {
  const sim = useSim(retryMachine)
  const { failures, over } = sim.state
  const attempts = failures + (over === 'aborted' ? 0 : 1)
  return (
    <VisualFrame id="spark-task-retry">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Stages tab"
              {...(over === 'aborted'
                ? { state: 'failed' as const, word: 'job aborted' }
                : { word: over === 'ok' ? 'complete' : 'active' })}
            >
              <Token id="line">
                Tasks: {over === 'ok' ? 48 : 47}/48
                {failures > 0 && ` (${failures} failed)`}
              </Token>
            </Place>
            <Place name="Attempts of task 37" stack word={`${attempts} of ${MAX_FAILURES}`}>
              {Array.from({ length: attempts }, (_, i) => (
                <Token
                  key={i}
                  id={`attempt-${i}`}
                  {...(i < failures
                    ? { state: 'failed' as const, word: 'failed' }
                    : over === 'ok'
                      ? { word: 'succeeded' }
                      : { state: 'active' as const, word: 'runs' })}
                >
                  attempt {i + 1}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<RetryState, 'fail' | 'succeed'>
            sim={sim}
            label="Task 37"
            actions={[
              { label: 'The attempt fails', event: 'fail' },
              { label: 'The attempt succeeds', event: 'succeed' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const COUNTERS = [
  { value: 'variable', label: 'Python variable' },
  { value: 'accumulator', label: 'Accumulator' },
] as const

/** Learn step 5: executors work on their own copy of a driver variable. */
export function SparkCodePlace() {
  const [kind, setKind] = useState<Counter>('variable')
  const [ran, setRan] = useState(true)
  const comesBack = kind === 'accumulator'
  return (
    <VisualFrame id="spark-code-place">
      {() => (
        <>
          <div className="controls">
            <Choice label="Count rows with a" options={COUNTERS} value={kind} onChange={setKind} />
            <Choice
              label="Show the moment"
              options={[
                { value: 'before', label: 'Before foreach' },
                { value: 'after', label: 'After foreach' },
              ]}
              value={ran ? 'after' : 'before'}
              onChange={(v) => setRan(v === 'after')}
            />
          </div>
          <CodePanel
            label="check runs on executors, the rest on the driver"
            lines={COUNTER_CODE[kind]}
            current={ran ? COUNTER_CODE[kind].length - 1 : 0}
          />
          <div className="scene">
            <Place name="Driver" kind="process">
              <Token id="seen">
                seen = <strong>{ran && comesBack ? 6 : 0}</strong>
              </Token>
            </Place>
            <div className="boxes">
              {EXECUTORS.map((name) => (
                <Place key={name} name={name} kind="process" empty="has no copy yet">
                  {ran && (
                    <Token id={`copy ${name}`}>
                      its copy: seen = <strong>3</strong>
                    </Token>
                  )}
                </Place>
              ))}
            </div>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {!ran
              ? 'The driver has the variable. The function is sent to the executors with each task.'
              : comesBack
                ? 'Each task sends its count back when it ends, and the driver adds them: print shows 6.'
                : `Each executor counted ${plural(3, 'row')} in its own copy. The driver’s variable never changed: print shows 0.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
