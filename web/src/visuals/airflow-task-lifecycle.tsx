import { CodePanel } from './kit/CodePanel'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { startAt } from './kit/sim'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  parseCode,
  parseMachine,
  queryLine,
  runsMachine,
  TASK_NAMES,
  type ParseEvent,
  type ParseState,
  type RunsEvent,
  type RunsState,
} from './models/airflow-dag-basics'
import {
  CODE,
  codeLine,
  machine,
  question,
  SCHEDULER_OPTIONS,
  TASKS,
  WORKER_OPTIONS,
  type AirflowEvent,
  type AirflowState,
  type Row,
} from './models/airflow-task-lifecycle'

const HEARTBEAT = { none: 'not running', fresh: 'arriving', stopped: 'stopped' } as const

function facts(s: AirflowState): Fact[] {
  const { load, report } = s.rows
  return [
    { name: 'load.state', value: load.state },
    { name: 'load.try_number', value: String(load.tries) },
    { name: 'load heartbeats', value: HEARTBEAT[load.heartbeat] },
    { name: 'report.state', value: report.state },
    { name: 'report.try_number', value: String(report.tries) },
  ]
}

function rowState(row: Row): PartState {
  if (row.heartbeat === 'stopped') return 'stale'
  if (row.state === 'running') return 'active'
  if (row.state === 'failed' || row.state === 'upstream_failed') return 'failed'
  if (row.state === 'none' || row.state === 'success') return 'idle'
  return 'waiting'
}

function process(s: AirflowState, name: 'scheduler' | 'worker', up: boolean) {
  if (!up) return { state: 'failed', word: 'killed' } as const
  return s.acting?.part === name
    ? ({ state: 'active', word: s.acting.word } as const)
    : ({ state: 'idle', word: 'up' } as const)
}

type PartName = 'scheduler' | 'queue' | 'worker' | 'database' | 'api'

interface AirflowSceneProps {
  s: AirflowState
  still: boolean
  /** The parts to draw; all of them by default. */
  parts?: readonly PartName[]
}

function AirflowScene({ s, still, parts }: AirflowSceneProps) {
  const has = (name: PartName) => !parts || parts.includes(name)
  const { worker } = s
  return (
    <div className={parts ? 'scene-small' : 'scene-airflow'}>
      <Scene still={still}>
        {has('scheduler') && (
          <Place
            name="Scheduler"
            kind="process"
            {...process(s, 'scheduler', s.scheduler)}
            empty={s.scheduler ? 'reads the rows in a loop' : 'nothing gets scheduled'}
          />
        )}
        {has('queue') && (
          <Place name="Executor queue" kind="store" empty="no messages">
            {s.queue.map((t) => (
              <Token key={t} id={`msg-${t}`} from={`row-${t}`} state="new" word="next">
                run {t}
              </Token>
            ))}
          </Place>
        )}
        {has('worker') && (
          <Place
            name="Worker"
            kind="process"
            {...process(s, 'worker', worker.up)}
            empty={worker.up ? 'slot free' : 'its task is gone'}
          >
            {worker.task && (
              <Token id={`msg-${worker.task}`} state="active" word="running">
                {worker.task}
              </Token>
            )}
          </Place>
        )}
        {has('database') && (
          <Place name="Metadata database" kind="store" stack>
            {TASKS.map((t) => {
              const row = s.rows[t]
              return (
                <Token
                  key={t}
                  id={`row-${t}`}
                  rev={`${row.state} ${row.tries} ${row.heartbeat}`}
                  state={rowState(row)}
                  word={row.state}
                >
                  {t}
                  {row.tries > 1 && ` (try ${row.tries})`}
                  {row.heartbeat === 'stopped' && ' (no heartbeat)'}
                </Token>
              )
            })}
          </Place>
        )}
        {has('api') && (
          <Place name="API server" kind="process" word="up" empty="waits for task reports">
            {s.report && (
              <Token id="report" rev={s.report.count}>
                last report: {s.report.text}
              </Token>
            )}
          </Place>
        )}
      </Scene>
    </div>
  )
}

export default function AirflowTaskLifecycle() {
  const sim = useSim(machine)
  const s = sim.state
  const open = question(s)
  const aboutWorker = open === 'worker' || (open === null && s.guessWorker !== undefined)
  const aboutScheduler = open === 'scheduler' || s.guessScheduler !== undefined

  return (
    <VisualFrame id="airflow-task-lifecycle">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <Inspector
                label="Rows in task_instance"
                facts={facts(s)}
                before={sim.before && facts(sim.before)}
              />
              <CodePanel
                label="orders_nightly.py (part)"
                lines={CODE}
                current={codeLine(s, sim.event) ?? []}
              />
            </>
          }
        >
          <AirflowScene s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />
          {aboutWorker ? (
            <Predict
              key="worker"
              question="the worker is dead and the row says running. Who corrects the row?"
              options={WORKER_OPTIONS}
              answer={WORKER_OPTIONS[0]}
              prediction={s.guessWorker}
              onPredict={(value) => sim.send({ type: 'guessWorker', value })}
              revealed={s.timedOut}
              why="A dead process cannot report. That is why a killed task can look alive for minutes."
            />
          ) : (
            aboutScheduler && (
              <Predict
                key="scheduler"
                question="load is running. If the scheduler dies now, what happens to load?"
                options={SCHEDULER_OPTIONS}
                answer={SCHEDULER_OPTIONS[0]}
                prediction={s.guessScheduler}
                onPredict={(value) => sim.send({ type: 'guessScheduler', value })}
                revealed={s.rows.load.state === 'success'}
                why="Running a task takes a worker, the API server and the database. The scheduler decides what may start."
              />
            )
          )}
          <SimActions
            sim={sim}
            label="Break it"
            actions={[
              s.worker.up
                ? { label: 'Kill worker', event: { type: 'killWorker' } }
                : { label: 'Start worker', event: { type: 'startWorker' } },
              s.scheduler
                ? { label: 'Kill scheduler', event: { type: 'killScheduler' } }
                : { label: 'Start scheduler', event: { type: 'startScheduler' } },
              { label: 'Task raises an error', event: { type: 'taskError' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// Small views for the Learn steps of de9-airflow/01-architecture.

/** Step 1: a DAG is written once; every run gets its own task instances. */
export function AirflowDagRuns() {
  const sim = useSim(runsMachine)
  const { runs } = sim.state
  return (
    <VisualFrame id="airflow-dag-runs">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="DAG file" stack>
                {TASK_NAMES.map((t) => (
                  <Token key={t} id={`dag-${t}`}>
                    task {t}
                  </Token>
                ))}
              </Place>
              <Place name="Task instances in the database" kind="store" stack empty="no rows">
                {runs.map((done, i) => (
                  <Token
                    key={i}
                    id={`run-${i}`}
                    rev={String(done)}
                    state={done ? 'idle' : 'new'}
                    word={done ? '3 × success' : '3 × none'}
                  >
                    Night {i + 1}: {TASK_NAMES.join(', ')}
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<RunsState, RunsEvent>
            sim={sim}
            label="Let time pass"
            actions={[
              { label: 'Next night', event: 'night' },
              { label: 'Tasks finish', event: 'work' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const handOver = startAt<AirflowState, AirflowEvent>(
  machine,
  [{ type: 'schedule' }],
  'The scheduler found that load may run and set its row to scheduled. Now hand it over, part by part.',
)

/** Step 2: which part does what, as one task is handed over. */
export function AirflowComponents() {
  const sim = useSim(handOver)
  return (
    <VisualFrame id="airflow-components">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <AirflowScene s={sim.state} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Hand over load"
            actions={[
              { label: 'Scheduler queues it', event: { type: 'queue' } },
              { label: 'Worker starts it', event: { type: 'start' } },
              { label: 'Worker ends it', event: { type: 'finish' } },
            ]}
          />
        </div>
      )}
    </VisualFrame>
  )
}

/** Step 3: top-level code runs on every parse, the body of a task does not. */
export function AirflowParseLoop() {
  const sim = useSim(parseMachine)
  const s = sim.state
  const queried = sim.before !== null && s.queries > sim.before.queries
  return (
    <VisualFrame id="airflow-parse-loop">
      {({ reducedMotion }) => (
        <>
          <CodePanel
            label="orders_nightly.py (part); the marked line queries Postgres"
            lines={parseCode(s.topLevel)}
            current={queryLine(s.topLevel)}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="DAG processor" kind="process" word="up">
                <Token id="parses" rev={s.parses}>
                  parsed the file {s.parses} ×
                </Token>
              </Place>
              <Place name="Worker" kind="process" word="up">
                <Token id="runs" rev={s.runs}>
                  ran load {s.runs} ×
                </Token>
              </Place>
              <Place name="Postgres" kind="store">
                <Token
                  id="queries"
                  rev={s.queries}
                  state={queried ? 'active' : 'idle'}
                  word={queried ? 'one more' : ''}
                >
                  got the query {s.queries} ×
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<ParseState, ParseEvent>
            sim={sim}
            label="Let time pass, then fix the file"
            actions={[
              { label: '30 seconds pass', event: 'parse' },
              { label: 'load runs', event: 'run' },
              {
                label: s.topLevel ? 'Move query into task' : 'Move query to top level',
                event: 'move',
              },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const running = startAt<AirflowState, AirflowEvent>(
  machine,
  [{ type: 'schedule' }, { type: 'queue' }, { type: 'start' }],
  'load is running on a worker, try 1 of 2. How will it end?',
)

/** Step 4: the state of a running task instance, and the way through a retry. */
export function AirflowTaskStates() {
  const sim = useSim(running)
  return (
    <VisualFrame id="airflow-task-states">
      {({ reducedMotion }) => (
        <>
          <AirflowScene s={sim.state} still={reducedMotion} parts={['worker', 'database']} />
          <MiniSim
            sim={sim}
            label="What happens to load"
            actions={[
              { label: 'It succeeds', event: { type: 'finish' } },
              { label: 'It raises an error', event: { type: 'taskError' } },
              sim.state.rows.load.state === 'scheduled'
                ? { label: 'Queue the retry', event: { type: 'queue' } }
                : sim.state.rows.load.state === 'queued'
                  ? { label: 'Start the retry', event: { type: 'start' } }
                  : {
                      label: 'Retry delay ends',
                      event: { type: 'schedule' },
                      when: sim.state.rows.load.state === 'up_for_retry',
                    },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const restart = startAt<AirflowState, AirflowEvent>(
  machine,
  [{ type: 'schedule' }, { type: 'queue' }, { type: 'start' }],
  'load is running. Kill the scheduler, let load end, and see what the next scheduler knows.',
)

/** Step 5: states live in the database, so a new scheduler goes on where the old one stopped. */
export function AirflowDbMemory() {
  const sim = useSim(restart)
  const s = sim.state
  return (
    <VisualFrame id="airflow-db-memory">
      {({ reducedMotion }) => (
        <>
          <AirflowScene s={s} still={reducedMotion} parts={['scheduler', 'worker', 'database']} />
          <MiniSim
            sim={sim}
            label="Restart the scheduler"
            actions={[
              s.scheduler
                ? { label: 'Kill scheduler', event: { type: 'killScheduler' } }
                : { label: 'Start scheduler', event: { type: 'startScheduler' } },
              { label: 'load ends', event: { type: 'finish' } },
              { label: 'Schedule report', event: { type: 'schedule' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
