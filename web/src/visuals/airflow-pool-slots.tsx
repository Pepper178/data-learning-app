import { useMemo, useState } from 'react'

import { SlotGrid, Timeline, TimelineRow } from './airflow-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { PredictOnce } from './predict-once'

import {
  active,
  code,
  codeLines,
  DEFAULTS,
  financeDone,
  heldBy,
  inPool,
  PERIODS,
  RUNS,
  slotMachine,
  total,
  waitingOf,
  type Limits,
  type SlotState,
} from './models/airflow-pool-slots'
import {
  CALLS,
  EXECUTORS,
  full,
  gateMachine,
  GATES,
  POOL,
  poolMachine,
  READY,
  RULE_NOTE,
  running,
  TASK_SECONDS,
  used,
  weights,
  type Executor,
  type GateEvent,
  type GateState,
  type PoolEvent,
  type PoolState,
  type Rule,
} from './models/airflow-limit-views'

const CONTROLS: { key: keyof Limits; label: string; values: readonly [number, number] }[] = [
  { key: 'pool', label: 'Pool slots', values: [3, 6] },
  { key: 'maxActiveTasks', label: 'max_active_tasks', values: [2, 4] },
  { key: 'maxActiveRuns', label: 'max_active_runs', values: [1, 2] },
  { key: 'parallelism', label: 'parallelism', values: [4, 8] },
  { key: 'weight', label: 'priority_weight of finance', values: [1, 10] },
]

export default function AirflowPoolSlots() {
  const [limits, setLimits] = useState(DEFAULTS)
  return (
    <VisualFrame id="airflow-pool-slots">
      {({ reducedMotion }) => (
        <>
          <div className="controls controls--tight">
            {CONTROLS.map(({ key, label, values }) => (
              <Choice
                key={key}
                label={label}
                options={values.map((v) => ({ value: String(v), label: String(v) }))}
                value={String(limits[key])}
                onChange={(v) => setLimits({ ...limits, [key]: Number(v) })}
              />
            ))}
          </div>
          <Slots key={JSON.stringify(limits)} limits={limits} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function LimitRow({
  id,
  name,
  value,
  max,
}: {
  id: string
  name: string
  value: number
  max: number
}) {
  const isFull = value >= max
  return (
    <Token
      id={id}
      rev={value}
      state={isFull ? 'waiting' : 'idle'}
      word={`${value} of ${max}${isFull ? ', full' : ''}`}
    >
      {name}
    </Token>
  )
}

function SlotScene({ limits, s, still }: { limits: Limits; s: SlotState; still: boolean }) {
  const holders = RUNS.flatMap((r) =>
    Array.from({ length: s.running[r.id] }, (_, i) => ({
      id: `${r.id}-${i}`,
      name: r.short,
      hangs: s.hung === r.id && i === 0,
    })),
  )
  const started = s.history.length > 0
  const activeOrders = (['orders1', 'orders2'] as const).filter(
    (id) => active(limits, s, id) && waitingOf(s, id) + s.running[id] > 0,
  ).length
  return (
    <Scene still={still}>
      <Place name="Runs and their tasks" kind="store" stack>
        {RUNS.map((r) => {
          const left = waitingOf(s, r.id)
          const isActive = active(limits, s, r.id)
          const held = started ? heldBy(limits, s, r.id) : []
          return (
            <Token
              key={r.id}
              id={`run-${r.id}`}
              rev={`${left} ${held.join()}`}
              state={left > 0 ? 'waiting' : 'idle'}
              word={
                !isActive
                  ? 'run not created yet'
                  : left > 0
                    ? `${left} scheduled`
                    : s.running[r.id] > 0
                      ? 'last tasks run'
                      : 'all done'
              }
            >
              {r.name}
              {held.length > 0 && (
                <>
                  <br />
                  held by {held.join(', ')}
                </>
              )}
            </Token>
          )
        })}
      </Place>
      <Place name="Limits the scheduler checks" stack>
        <LimitRow id="pool" name="pool postgres_orders" value={inPool(s)} max={limits.pool} />
        {RUNS.filter((r) => s.running[r.id] > 0).map((r) => (
          <LimitRow
            key={r.id}
            id={`active-${r.id}`}
            name={`max_active_tasks, ${r.short}`}
            value={s.running[r.id]}
            max={limits.maxActiveTasks}
          />
        ))}
        <LimitRow
          id="runs"
          name="max_active_runs, orders_load"
          value={activeOrders}
          max={limits.maxActiveRuns}
        />
        <LimitRow id="parallelism" name="parallelism" value={total(s)} max={limits.parallelism} />
      </Place>
      <Place name="Running tasks" kind="process" word={`${total(s)} of ${limits.parallelism}`}>
        {Array.from({ length: limits.parallelism }, (_, i) => {
          const h = holders[i]
          return h ? (
            <Token
              key={i}
              id={h.id}
              rev={s.history.length}
              state={h.hangs ? 'failed' : 'active'}
              word={h.hangs ? 'hangs' : ''}
            >
              {h.name}
            </Token>
          ) : (
            <Token key={i} id={`free-${i}`} state="stale" word="">
              free
            </Token>
          )
        })}
      </Place>
    </Scene>
  )
}

const MINUTES = Array.from({ length: PERIODS }, (_, i) => String(i * 10))

function Slots({ limits, still }: { limits: Limits; still: boolean }) {
  const machine = useMemo(() => slotMachine(limits), [limits])
  const sim = useSim(machine)
  const { s } = sim.state
  const done = financeDone(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Where each limit is set; marked: full now"
            lines={code(limits)}
            current={codeLines(limits, s)}
          />
          <CodePanel
            label="The pool"
            lines={['airflow pools set \\', `  postgres_orders ${limits.pool} "orders DB"`]}
          />
          <div className="readouts">
            <Readout value={`${total(s)} of ${limits.parallelism}`} label="slots in use" />
            <Readout
              value={done === null ? 'not yet' : `${done} min`}
              label="finance_close done"
              tone={done !== null && done <= 10 ? 'good' : 'neutral'}
            />
          </div>
          <p className="viz__note">
            Example limits, smaller than the defaults. Every task takes ten minutes.
          </p>
        </>
      }
    >
      <SlotScene limits={limits} s={s} still={still} />
      <SlotGrid
        caption="Running tasks of each run, by minute"
        corner="from min"
        columns={MINUTES}
        rows={RUNS.map((r) => ({
          name: r.short,
          cells: s.history.map((h) => ({
            text: String(h[r.id]),
            ...(h[r.id] > 0 && { state: 'active' as const }),
          })),
        }))}
      />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          s.hung
            ? { label: 'Its timeout ends it', event: { type: 'timeout' } }
            : { label: 'A task of orders_load hangs', event: { type: 'hang' } },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/07-concurrency-and-pools.

const EXECUTOR_OPTIONS = (Object.keys(EXECUTORS) as Executor[]).map((value) => ({
  value,
  label: value,
}))
const SECONDS = ['0 s', '5', '10', '15', '20', '25'] as const

/** Step 1: the same task under three executors. */
export function AirflowExecutorPlace() {
  const [executor, setExecutor] = useState<Executor>('CeleryExecutor')
  const e = EXECUTORS[executor]
  return (
    <VisualFrame id="airflow-executor-place">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Executor"
            options={EXECUTOR_OPTIONS}
            value={executor}
            onChange={setExecutor}
          />
          <Scene still={reducedMotion}>
            <Place name={e.where} kind="process" state="active" word="runs the task">
              <Token id="task" rev={executor} state="active" word="">
                {e.inside}
              </Token>
            </Place>
          </Scene>
          <Timeline label="From queued to done, in seconds" ticks={SECONDS}>
            <TimelineRow
              columns={SECONDS.length}
              name="load_prices"
              word={`${e.start} s to start, ${TASK_SECONDS} s to run`}
              spans={[
                { from: 0, to: e.start / 5, state: 'waiting' },
                { from: e.start / 5, to: (e.start + TASK_SECONDS) / 5, state: 'active' },
              ]}
            />
          </Timeline>
          <p className="stepper__caption" aria-live="polite">
            {e.note} Example times.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Step 2: raising a limit helps only when that one is full. */
export function AirflowLowestLimit() {
  const sim = useSim(gateMachine)
  const s = sim.state
  const count = running(s)
  return (
    <VisualFrame id="airflow-lowest-limit">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="One run of the DAG" stack>
                <Token id="running" rev={count} state="active" word="running">
                  {count} tasks
                </Token>
                {READY > count && (
                  <Token id="waiting" rev={count} state="waiting" word="scheduled">
                    {READY - count} tasks
                  </Token>
                )}
              </Place>
              <Place name="Limits" stack>
                {(Object.keys(GATES) as GateEvent[]).map((key) => (
                  <Token
                    key={key}
                    id={key}
                    rev={s[key]}
                    state={full(s).includes(key) ? 'waiting' : 'idle'}
                    word={`${count} of ${s[key]}${full(s).includes(key) ? ', full' : ''}`}
                  >
                    {GATES[key]}
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<GateState, GateEvent>
            sim={sim}
            label="Raise a limit"
            actions={[
              { label: 'parallelism to 64', event: 'parallelism' },
              { label: 'Pool to 20', event: 'pool' },
              { label: 'max_active_tasks to 30', event: 'maxActiveTasks' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Step 3: tasks take slots from the pool; a heavy one needs two at once. */
export function AirflowPoolTurns() {
  const sim = useSim(poolMachine)
  const s = sim.state
  const token = (i: number, isRunning: boolean) => {
    const slots = CALLS[i]?.slots ?? 1
    return (
      <Token
        key={i}
        id={`call-${i}`}
        state={isRunning ? 'active' : 'waiting'}
        word={isRunning ? `holds ${slots}` : `needs ${slots}`}
      >
        {CALLS[i]?.name}
      </Token>
    )
  }
  return (
    <VisualFrame id="airflow-pool-turns">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Scheduled" stack empty="nobody waits">
                {s.waiting.map((i) => token(i, false))}
              </Place>
              <Place
                name="Pool partner_api"
                stack
                word={`${used(s)} of ${POOL} used`}
                empty="3 free slots"
              >
                {s.running.map((i) => token(i, true))}
              </Place>
            </Scene>
          </div>
          <MiniSim<PoolState, PoolEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Start the next task', event: 'start' },
              { label: 'The oldest task ends', event: 'end' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const RULES = [
  { value: 'downstream', label: 'downstream' },
  { value: 'upstream', label: 'upstream' },
  { value: 'absolute', label: 'absolute' },
] as const

/** Step 4: how the priority of a task is added up. */
export function AirflowPriorityWeights() {
  const [rule, setRule] = useState<Rule>('downstream')
  const [raised, setRaised] = useState(false)
  const rows = weights(rule, raised ? 10 : 1)
  const top = Math.max(...rows.map((r) => r.total))
  const equal = rows.every((r) => r.total === top)
  return (
    <VisualFrame id="airflow-priority-weights">
      {() => (
        <>
          <div className="controls">
            <Choice label="weight_rule" options={RULES} value={rule} onChange={setRule} />
            <Toggle label="priority_weight=10 on report" pressed={raised} onChange={setRaised} />
          </div>
          <CodePanel
            label="Two DAGs"
            lines={['extract >> clean >> load >> report', 'clean_logs']}
          />
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Own</th>
                <th scope="col">Total</th>
                <th scope="col">If all wait</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th scope="row">{r.name}</th>
                  <td>{r.own}</td>
                  <td>
                    <strong>{r.total}</strong>
                  </td>
                  <td>{equal ? 'equal' : r.total === top ? '▶ first' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="stepper__caption" aria-live="polite">
            {RULE_NOTE[rule]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
