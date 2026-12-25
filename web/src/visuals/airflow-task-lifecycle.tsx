import { CodePanel } from './kit/CodePanel'
import { Inspector, type Fact } from './kit/Inspector'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  CODE,
  codeLine,
  machine,
  question,
  SCHEDULER_OPTIONS,
  TASKS,
  WORKER_OPTIONS,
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

function AirflowScene({ s, still }: { s: AirflowState; still: boolean }) {
  const { worker } = s
  return (
    <div className="scene-airflow">
      <Scene still={still}>
        <Place
          name="Scheduler"
          kind="process"
          {...process(s, 'scheduler', s.scheduler)}
          empty={s.scheduler ? 'reads the rows in a loop' : 'nothing gets scheduled'}
        />
        <Place name="Executor queue" kind="store" empty="no messages">
          {s.queue.map((t) => (
            <Token key={t} id={`msg-${t}`} from={`row-${t}`} state="new" word="next">
              run {t}
            </Token>
          ))}
        </Place>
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
        <Place name="API server" kind="process" word="up" empty="waits for task reports">
          {s.report && (
            <Token id="report" rev={s.report.count}>
              last report: {s.report.text}
            </Token>
          )}
        </Place>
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
