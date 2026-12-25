import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { PredictOnce } from './predict-once'

import {
  code,
  codeLines,
  CONFIG,
  databaseBytes,
  formatBytes,
  objectBytes,
  VALUES,
  xcomMachine,
  type Backend,
  type Return,
  type TaskState,
  type XcomConfig,
  type XcomState,
} from './models/airflow-xcom-size'
import {
  CALL_CODE,
  CALL_LINES,
  callMachine,
  lookup,
  PAYMENTS_PATH,
  ROW_BYTES,
  ROW_STEPS,
  SOURCES,
  type CallEvent,
  type CallState,
  type Source,
} from './models/airflow-xcom-views'

const RETURNS = (Object.keys(VALUES) as Return[]).map((value) => ({
  value,
  label: VALUES[value].label,
}))
const BACKENDS = [
  { value: 'database', label: 'Database (default)' },
  { value: 'object', label: 'Object storage' },
] as const

export default function AirflowXcomSize() {
  const [value, setValue] = useState<Return>('path')
  const [backend, setBackend] = useState<Backend>('database')
  const config = useMemo(() => ({ value, backend }), [value, backend])
  return (
    <VisualFrame id="airflow-xcom-size">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="extract returns" options={RETURNS} value={value} onChange={setValue} />
            <Choice label="XCom backend" options={BACKENDS} value={backend} onChange={setBackend} />
          </div>
          <Journey key={`${value} ${backend}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const TASK_STATE: Record<TaskState, PartState> = {
  none: 'idle',
  running: 'active',
  success: 'idle',
  failed: 'failed',
  upstream_failed: 'failed',
}

function Worker({
  s,
  task,
  config,
}: {
  s: XcomState
  task: 'extract' | 'load'
  config: XcomConfig
}) {
  const v = VALUES[config.value]
  const has = s.memory === task
  return (
    <Place
      name={task === 'extract' ? 'Worker 1' : 'Worker 2'}
      kind="process"
      {...(has && { state: 'active', word: `runs ${task}` })}
      empty="nothing in memory"
    >
      {has && (
        <Token
          id={`memory-${task}`}
          state="active"
          word="in memory"
          {...(task === 'load' && { from: s.object > 0 ? 'object' : 'row' })}
        >
          {v.python}, {formatBytes(v.bytes)}
        </Token>
      )}
    </Place>
  )
}

function Journey({ config, still }: { config: XcomConfig; still: boolean }) {
  const machine = useMemo(() => xcomMachine(config), [config])
  const sim = useSim(machine)
  const { s } = sim.state
  const total = databaseBytes(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The DAG file (part)"
            lines={code(config.value)}
            current={codeLines(sim.event)}
          />
          <CodePanel label="airflow.cfg (class name shortened)" lines={CONFIG[config.backend]} />
          <div className="readouts">
            <Readout
              value={formatBytes(total)}
              label={s.older > 0 ? 'in xcom, one day' : 'in xcom, this run'}
              tone={total > 1e6 ? 'bad' : 'neutral'}
            />
            <Readout value={formatBytes(objectBytes(s))} label="in object storage" />
          </div>
          <p className="viz__note">Example sizes. On Postgres the value column is JSONB.</p>
        </>
      }
    >
      <div className="scene-airflow">
        <Scene still={still}>
          <Worker s={s} task="extract" config={config} />
          <Place name="API server" kind="process" word="up">
            <Token id="api" rev={sim.history.length}>
              {s.row
                ? s.load === 'none'
                  ? 'stored the XCom of extract'
                  : 'gave the XCom to load'
                : s.extract === 'failed'
                  ? 'the database refused the XCom'
                  : 'waits for requests'}
            </Token>
          </Place>
          <Worker s={s} task="load" config={config} />
          <Place name="Metadata database" kind="store" stack>
            {(['extract', 'load'] as const).map((t) => (
              <Token key={t} id={`task-${t}`} rev={s[t]} state={TASK_STATE[s[t]]} word={s[t]}>
                task_instance: {t}
              </Token>
            ))}
            {s.row && (
              <Token
                id="row"
                from="memory-extract"
                state={s.load === 'none' ? 'new' : 'idle'}
                word={formatBytes(s.row.bytes)}
              >
                xcom: extract, return_value
                <br />
                {s.row.value}
              </Token>
            )}
            {s.older > 0 && (
              <Token id="older" word={formatBytes(total - (s.row?.bytes ?? 0))}>
                xcom: {s.older} rows of the other runs
              </Token>
            )}
          </Place>
          <Place
            name="Object storage"
            kind="store"
            stack
            empty={config.backend === 'object' ? 'no XCom files' : 'not used by this backend'}
          >
            {s.object > 0 && (
              <Token id="object" from="memory-extract" word={formatBytes(s.object)}>
                return_value.json
              </Token>
            )}
            {s.object > 0 && s.older > 0 && (
              <Token id="objects" word={formatBytes(objectBytes(s) - s.object)}>
                {s.older} older files
              </Token>
            )}
          </Place>
        </Scene>
      </div>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          {
            label: s.memory === 'load' ? 'Kill worker 2' : 'Kill worker 1',
            event: { type: 'kill' },
          },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/05-taskflow-and-xcom.

/** Step 1: while the file is parsed, a call returns a placeholder and makes the dependency. */
export function AirflowTaskflowCall() {
  const sim = useSim(callMachine)
  const s = sim.state
  const parsed = s !== 'file'
  return (
    <VisualFrame id="airflow-taskflow-call">
      {({ reducedMotion }) => (
        <>
          <CodePanel label="The DAG file (part)" lines={CALL_CODE} current={CALL_LINES[s]} />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="DAG processor" kind="process" stack empty="file not parsed yet">
                {parsed && (
                  <Token id="placeholder" word="placeholder">
                    n = result of count_rows
                  </Token>
                )}
                {parsed && <Token id="edge">count_rows → check</Token>}
              </Place>
              <Place name="Worker" kind="process" stack empty="no task has run">
                {(s === 'counted' || s === 'checked') && (
                  <Token id="returned">count_rows returned 1250</Token>
                )}
                {s === 'checked' && (
                  <Token id="argument" from="returned" state="new" word="a real number">
                    check got n = 1250
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<CallState, CallEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Parse the file', event: 'parse' },
              { label: 'count_rows runs', event: 'count' },
              { label: 'check runs', event: 'check' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const WAYS = [
  { value: 'rows', label: 'return rows' },
  { value: 'path', label: 'return path' },
] as const

/** Step 2: the row grows with the data, unless the data goes somewhere else. */
export function AirflowPassReference() {
  const [way, setWay] = useState<'rows' | 'path'>('rows')
  const [index, setIndex] = useState(1)
  const rows = ROW_STEPS[index] ?? ROW_STEPS[0]
  const data = formatBytes(rows * ROW_BYTES)
  const reference = way === 'path'
  const inDatabase = reference ? formatBytes(PAYMENTS_PATH.length) : data
  return (
    <VisualFrame id="airflow-pass-reference">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="The task ends with" options={WAYS} value={way} onChange={setWay} />
            <Slider
              label="Payments today"
              min={0}
              max={ROW_STEPS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => (ROW_STEPS[i] ?? 0).toLocaleString('en-US')}
            />
          </div>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="XCom row in the database" kind="store" stack>
                <Token id="xcom" rev={`${way} ${index}`} word={inDatabase}>
                  {reference ? PAYMENTS_PATH : '[{"payment_id": 1, …}, …]'}
                </Token>
              </Place>
              <Place name="Object storage" kind="store" stack empty="nothing written">
                {reference && (
                  <Token id="data" rev={index} word={data}>
                    payments/2026-12-05/
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {reference
              ? `The task wrote ${data} to the lake. The row holds ${inDatabase}, on a quiet day and on a busy one.`
              : `Every payment travels through the metadata database: ${data} in one row, and again in tomorrow’s.`}{' '}
            Example: {ROW_BYTES} bytes per payment.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Step 3: a connection id is looked up in a fixed order of places. */
export function AirflowConnectionLookup() {
  const [defined, setDefined] = useState<ReadonlySet<Source>>(new Set(['env', 'database']))
  const steps = lookup(defined)
  const found = steps.find((s) => s.result === 'found')
  return (
    <VisualFrame id="airflow-connection-lookup">
      {({ reducedMotion }) => (
        <>
          <div className="controls" role="group" aria-label="Where postgres_orders is defined">
            {SOURCES.map((s, i) => (
              <Toggle
                key={s.id}
                label={['Vault', 'Environment', 'Database'][i] ?? s.name}
                pressed={defined.has(s.id)}
                onChange={(on) => {
                  const next = new Set(defined)
                  if (on) next.add(s.id)
                  else next.delete(s.id)
                  setDefined(next)
                }}
              />
            ))}
          </div>
          <CodePanel label="The task" lines={['PostgresHook("postgres_orders")']} />
          <Scene still={reducedMotion}>
            <Place name="Airflow looks here, from the top" stack>
              {steps.map((s, i) => (
                <Token
                  key={s.id}
                  id={s.id}
                  rev={s.result}
                  state={
                    s.result === 'found' ? 'active' : s.result === 'not asked' ? 'stale' : 'idle'
                  }
                  word={s.result === 'found' ? `found: ${s.host}` : s.result}
                >
                  {i + 1}. {s.name}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {found
              ? `The task connects to ${found.host}. The first place that knows the id wins, and the DAG file stays the same.`
              : 'No place knows postgres_orders. The task fails because the connection is not defined.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
