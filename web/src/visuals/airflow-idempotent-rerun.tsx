import { useMemo, useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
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
  BATCH,
  CODE,
  codeLines,
  DAY_ROWS,
  isCopy,
  loadMachine,
  rows,
  type LoadState,
  type Write,
} from './models/airflow-idempotent-rerun'
import {
  fileMachine,
  LINES,
  NIGHTS,
  OUTAGE,
  STOCK,
  STOCK_CODE,
  stockMachine,
  timeoutNote,
  TIMEOUTS,
  tries,
  type FileEvent,
  type FileState,
  type FileWay,
  type Stock,
  type StockState,
} from './models/airflow-retry-views'

const WRITES = [
  { value: 'append', label: 'Append' },
  { value: 'delete-insert', label: 'Delete, then insert' },
  { value: 'transaction', label: 'One transaction' },
] as const

const TASK_STATE: Record<LoadState['task'], PartState> = {
  scheduled: 'waiting',
  running: 'active',
  up_for_retry: 'waiting',
  success: 'idle',
  failed: 'failed',
}

export default function AirflowIdempotentRerun() {
  const [write, setWrite] = useState<Write>('append')
  return (
    <VisualFrame id="airflow-idempotent-rerun">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="How does the task write?"
            options={WRITES}
            value={write}
            onChange={setWrite}
          />
          <Load key={write} write={write} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const partRows = (part: number) => `rows ${(part - 1) * BATCH + 1} to ${part * BATCH}`

function LoadScene({ s, still }: { s: LoadState; still: boolean }) {
  const alive = s.task === 'running'
  const crashed = s.task === 'up_for_retry' || s.task === 'failed'
  return (
    <Scene still={still}>
      <div className="boxes boxes--3">
        <Place
          name="Worker"
          kind="process"
          {...(alive
            ? { state: 'active', word: 'runs' }
            : crashed
              ? { state: 'failed', word: 'killed' }
              : {})}
          empty={crashed ? 'the task is gone' : 'no task'}
        >
          {alive && (
            <Token id="task" rev={s.starts}>
              load_payments, try {s.tries}
            </Token>
          )}
        </Place>
        <Place name="Metadata database" kind="store" stack>
          <Token id="row" rev={`${s.task} ${s.tries}`} state={TASK_STATE[s.task]} word={s.task}>
            load_payments
          </Token>
        </Place>
      </div>
      <Place
        name="Table payments_daily, one day"
        kind="store"
        stack
        word={`${rows(s.committed).toLocaleString('en-US')} rows for readers`}
        empty="no rows of this day"
      >
        {s.committed.map((b, i) => {
          const copy = isCopy(s.committed, i)
          return (
            <Token
              key={`${b.start}-${b.part}`}
              id={`batch-${b.start}-${b.part}`}
              from="task"
              rev={String(s.deleting)}
              state={s.deleting ? 'stale' : copy ? 'failed' : 'idle'}
              word={s.deleting ? 'delete not committed' : copy ? 'a second time' : 'committed'}
            >
              {partRows(b.part)}, start {b.start}
            </Token>
          )
        })}
        {s.open.map((b) => (
          <Token
            key={`${b.start}-${b.part}`}
            id={`batch-${b.start}-${b.part}`}
            from="task"
            state="waiting"
            word="not committed"
          >
            {partRows(b.part)}, start {b.start}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

function Load({ write, still }: { write: Write; still: boolean }) {
  const machine = useMemo(() => loadMachine(write), [write])
  const sim = useSim(machine)
  const { s } = sim.state
  const seen = rows(s.committed)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="In load_payments (part)"
            lines={CODE[write]}
            current={codeLines(write, s, sim.event)}
          />
          <div className="readouts">
            <Readout
              value={seen.toLocaleString('en-US')}
              label="rows a dashboard sees"
              tone={seen === DAY_ROWS ? 'good' : s.starts > 0 ? 'bad' : 'neutral'}
            />
            <Readout value={DAY_ROWS.toLocaleString('en-US')} label="payments that happened" />
          </div>
          <p className="viz__note">Example: 1,200 payments in one day, retries=2.</p>
        </>
      }
    >
      <LoadScene s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          { label: 'Kill the worker', event: { type: 'crash' } },
          { label: 'Clear the task', event: { type: 'clear' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Without the crash"
        actions={[{ label: 'Run the next statement', event: { type: 'statement' } }]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/03-idempotent-tasks.

const STOCK_WAYS = [
  { value: 'insert', label: 'INSERT' },
  { value: 'upsert', label: 'INSERT … ON CONFLICT' },
] as const

/** Step 1: running twice adds rows, or changes nothing. */
export function AirflowRunTwice() {
  const [way, setWay] = useState<Stock>('insert')
  return (
    <VisualFrame id="airflow-run-twice">
      {({ reducedMotion }) => (
        <>
          <Choice label="The task runs" options={STOCK_WAYS} value={way} onChange={setWay} />
          <StockTable key={way} way={way} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function StockTable({ way, still }: { way: Stock; still: boolean }) {
  const machine = useMemo(() => stockMachine(way), [way])
  const sim = useSim(machine)
  const { runs } = sim.state
  const copies = way === 'insert' ? runs : Math.min(runs, 1)
  return (
    <>
      <CodePanel label="SQL of the task" lines={STOCK_CODE[way]} />
      <Scene still={still}>
        <Place name="Table inventory_daily, 5 Dec" kind="store" stack empty="no rows">
          {Array.from({ length: copies }, (_, c) =>
            STOCK.map((r) => (
              <Token
                key={`${c}-${r.product}`}
                id={`${c}-${r.product}`}
                rev={way === 'upsert' ? runs : 0}
                state={c > 0 ? 'failed' : 'idle'}
                word={
                  c > 0
                    ? 'a copy'
                    : way === 'upsert' && runs > 1
                      ? `written ${runs} times`
                      : 'one row'
                }
              >
                product {r.product}, qty {r.qty}
              </Token>
            )),
          )}
        </Place>
      </Scene>
      <MiniSim<StockState, 'run'>
        sim={sim}
        label="Do"
        actions={[{ label: runs === 0 ? 'Run the task' : 'Run it again', event: 'run' }]}
      />
    </>
  )
}

const FILE_WAYS = [
  { value: 'direct', label: 'Over the old file' },
  { value: 'swap', label: 'Temporary file, then swap' },
] as const

/** Step 2: what readers get while a file is replaced. */
export function AirflowFileSwap() {
  const [way, setWay] = useState<FileWay>('direct')
  return (
    <VisualFrame id="airflow-file-swap">
      {({ reducedMotion }) => (
        <>
          <Choice label="The task writes" options={FILE_WAYS} value={way} onChange={setWay} />
          <Files key={way} way={way} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Files({ way, still }: { way: FileWay; still: boolean }) {
  const machine = useMemo(() => fileMachine(way), [way])
  const sim = useSim(machine)
  const s = sim.state
  const half = way === 'direct' && s.written !== null && !s.done
  const temporary = way === 'swap' && s.written !== null && !s.done
  const lines = half ? s.written : LINES
  return (
    <>
      <div className="scene-small">
        <Scene still={still}>
          <Place name="Disk" kind="store" stack>
            <Token
              id="final"
              rev={`${lines} ${s.done}`}
              {...(half && { state: 'failed' })}
              word={`${lines} lines${half ? ', cut' : ''}`}
            >
              stock.csv, {s.done || half ? 'new' : 'yesterday'}
            </Token>
            {temporary && (
              <Token
                id="temporary"
                rev={String(s.alive)}
                state={s.alive ? 'waiting' : 'stale'}
                word={`${s.written} lines`}
              >
                stock.csv.tmp
              </Token>
            )}
          </Place>
          <Place
            name="Task"
            kind="process"
            {...(s.alive
              ? { word: s.done ? 'success' : s.written === null ? 'ready' : 'writes' }
              : { state: 'failed', word: 'killed' })}
            empty={s.alive ? '500 new lines to write' : 'a retry will start again'}
          />
        </Scene>
      </div>
      <MiniSim<FileState, FileEvent>
        sim={sim}
        label="Do"
        actions={[
          { label: s.alive ? 'Write half' : 'Retry, write half', event: 'half' },
          { label: 'Crash', event: 'crash' },
          { label: way === 'swap' ? 'Write the rest and swap' : 'Write the rest', event: 'rest' },
        ]}
      />
    </>
  )
}

const RETRY_MINUTES = ['0 min', '10', '20', '30'] as const

/** Step 3: do the retries last longer than the outage? */
export function AirflowRetryWaits() {
  const [retries, setRetries] = useState(2)
  const [backoff, setBackoff] = useState(false)
  const list = tries(retries, backoff)
  const ok = list.at(-1)?.ok ?? false
  const last = list.at(-1)?.at ?? 0
  return (
    <VisualFrame id="airflow-retry-waits">
      {() => (
        <>
          <div className="controls">
            <Slider label="retries" min={0} max={4} value={retries} onChange={setRetries} />
            <Toggle label="retry_exponential_backoff=2" pressed={backoff} onChange={setBackoff} />
          </div>
          <Timeline label="A database failover of 25 minutes" ticks={RETRY_MINUTES}>
            <TimelineRow
              columns={RETRY_MINUTES.length}
              name="orders database"
              word={`down for ${OUTAGE} min`}
              spans={[{ from: 0, to: OUTAGE / 10, state: 'failed' }]}
            />
            <TimelineRow
              columns={RETRY_MINUTES.length}
              name="Tries of extract_orders"
              word={ok ? 'success' : '✕ failed'}
              spans={[]}
              marks={list.map((t) => t.at / 10)}
            >
              start at minute {list.map((t) => t.at).join(', ')}
            </TimelineRow>
          </Timeline>
          <p className="stepper__caption" aria-live="polite">
            {ok
              ? `Try ${list.length} starts at minute ${last}, after the database is back, and succeeds.`
              : `${list.length === 1 ? 'The only try falls' : `All ${list.length} tries fall`} into the outage. The last one starts at minute ${last}, and the task is failed.`}{' '}
            {backoff
              ? 'The shortest wait doubles each time: 5, 10, 20 minutes. Airflow can wait up to twice as long; the shortest waits are drawn.'
              : 'Every wait is retry_delay, 5 minutes.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const HOURS = ['0 h', '1 h', '2 h', '3 h'] as const

/** Step 4: a timeout between the slowest healthy run and forever. */
export function AirflowTimeoutChoice() {
  const [index, setIndex] = useState(0)
  const limit = TIMEOUTS[index] ?? TIMEOUTS[0]
  return (
    <VisualFrame id="airflow-timeout-choice">
      {() => (
        <>
          <Slider
            label="execution_timeout"
            min={0}
            max={TIMEOUTS.length - 1}
            value={index}
            onChange={setIndex}
            format={(i) => `${TIMEOUTS[i] ?? 0} min`}
          />
          <Timeline label="Five nights of compact_clicks" ticks={HOURS}>
            {NIGHTS.map(({ night, minutes }) => {
              const stopped = minutes === null || minutes > limit
              const end = stopped ? limit : minutes
              return (
                <TimelineRow
                  key={night}
                  columns={HOURS.length}
                  name={night}
                  word={stopped ? `✕ stopped after ${limit} min` : `success, ${minutes} min`}
                  spans={[{ from: 0, to: end / 60, state: stopped ? 'failed' : 'idle' }]}
                />
              )
            })}
          </Timeline>
          <p className="stepper__caption" aria-live="polite">
            {timeoutNote(limit)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
