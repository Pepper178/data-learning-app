import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  appSpeed,
  code,
  MACHINE,
  number,
  ranges,
  running,
  time,
  TOTAL,
  type Bounds,
  type Parts,
  type Query,
  type ReadState,
} from './models/jdbc-parallel-read'
import {
  DIRECTIONS,
  PAGES,
  PULL,
  type Direction,
  type PagesEvent,
  type PagesState,
} from './models/jdbc-views'
import { PredictOnce } from './predict-once'

const CORES = 16
const PARTS: readonly { value: string; label: string }[] = [
  { value: '1', label: 'no split' },
  { value: '4', label: '4' },
  { value: '8', label: '8' },
  { value: '16', label: '16' },
]
const BOUNDS: readonly { value: Bounds; label: string }[] = [
  { value: 'match', label: '1,000,000' },
  { value: 'narrow', label: '100,000' },
]

function Bars({ queries }: { queries: readonly Query[] }) {
  const biggest = Math.max(...queries.map((q) => q.rows))
  return (
    <ul className="bars" style={{ width: '100%' }} aria-label="Rows read by each task">
      {queries.map((q, i) => (
        <li key={i} className="bar-row" style={{ gridTemplateColumns: '7ch 1fr 8ch' }}>
          <span className="bar-row__name">Task {i + 1}</span>
          <span className="bar-row__track" aria-hidden="true">
            <span
              className={`bar-row__fill${q.attempt > 1 ? ' is-hot' : ''}`}
              style={{ width: `${(q.read / biggest) * 100}%` }}
            />
          </span>
          <span className="bar-row__value">
            {q.doneAt !== null ? `✓ ${time(q.doneAt)}` : number(Math.round(q.read / 1000) * 1000)}
          </span>
        </li>
      ))}
    </ul>
  )
}

function ReadScene({ s, still }: { s: ReadState; still: boolean }) {
  const open = running(s).length
  const app = appSpeed(s)
  const shown = s.queries.flatMap((q, i) => (i < 2 || i === s.queries.length - 1 ? [{ q, i }] : []))
  return (
    <Scene still={still}>
      <Place name="Queries Spark writes" stack empty="none yet">
        {shown.map(({ q, i }) => (
          <Token key={i} id={`where-${i}`} word={`${number(q.rows)} rows`}>
            {i + 1}: {q.where}
          </Token>
        ))}
        {s.queries.length > 3 && (
          <p className="box__empty">and {s.queries.length - 3} more between them</p>
        )}
      </Place>
      <Place
        name="Spark tasks"
        kind="process"
        word={`${open} of ${CORES} cores busy`}
        empty="not started"
      >
        {s.stage === 'running' || s.stage === 'done' ? <Bars queries={s.queries} /> : null}
      </Place>
      <Place
        name="Source database"
        kind="store"
        {...(app < 1
          ? { state: 'failed' as const, word: 'overloaded' }
          : { word: open > 0 ? 'keeps up' : 'calm' })}
      >
        <Token id="connections" rev={open}>
          {open} connection{open === 1 ? '' : 's'} from Spark
        </Token>
        <Token
          id="app"
          rev={app}
          {...(app < 1 ? { state: 'failed', word: 'slow' } : { word: 'normal' })}
        >
          its own app runs at {Math.round(app * 100)}% speed
        </Token>
      </Place>
    </Scene>
  )
}

export default function JdbcParallelRead() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const { lines, current } = code(s)
  const retried = s.queries.some((q) => q.attempt > 1)
  const biggest = Math.max(0, ...s.queries.map((q) => q.rows)) / TOTAL
  return (
    <VisualFrame id="jdbc-parallel-read">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="numPartitions"
              options={PARTS}
              value={String(s.parts)}
              onChange={(v) =>
                sim.send({ type: 'set', parts: Number(v) as Parts, bounds: s.bounds })
              }
            />
            <Choice
              label="upperBound"
              options={BOUNDS}
              value={s.bounds}
              onChange={(bounds) => sim.send({ type: 'set', parts: s.parts, bounds })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="PySpark" lines={lines} current={current} />
                <div className="readouts">
                  <Readout
                    value={s.stage === 'done' ? time(s.seconds) : '…'}
                    label={retried ? 'to read the table, with a retry' : 'to read the table'}
                  />
                  <Readout
                    value={s.queries.length === 0 ? '…' : `${Math.round(biggest * 100)}%`}
                    label="of the rows in the biggest query"
                    tone={s.queries.length > 1 ? (biggest > 0.5 ? 'bad' : 'good') : 'neutral'}
                  />
                </div>
                <p className="viz__note">
                  Example speeds: 10,000 rows a second for one connection; the database can give
                  80,000 in all, and its own app needs 20,000 of them.
                  {s.parts === 1 && ' Without a split, upperBound is not used.'}
                </p>
              </>
            }
          >
            <ReadScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[
                { label: 'The database closes the last connection', event: { type: 'drop' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: more cores do not help a read that is one task. */
export function OneConnection() {
  const [cores, setCores] = useState<'4' | '8' | '16'>('4')
  const n = Number(cores)
  return (
    <VisualFrame id="jdbc-one-connection">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Cores in the cluster"
            options={[
              { value: '4', label: '4' },
              { value: '8', label: '8' },
              { value: '16', label: '16' },
            ]}
            value={cores}
            onChange={setCores}
          />
          <Scene still={reducedMotion}>
            <Place name="Cluster" kind="process" word={`1 of ${n} cores busy`}>
              <Token id="core-1" state="active" word="reads">
                core 1: all of sales.orders
              </Token>
              <Token id="rest" state="stale" word="idle">
                {n - 1} other cores
              </Token>
            </Place>
            <Place name="erp-db, PostgreSQL" kind="store">
              <Token id="connection">1 connection, 1 query</Token>
            </Place>
          </Scene>
          <Say>
            The read takes 100 s with {n} cores. A bigger cluster only adds cores that wait. Example
            time.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the exact WHERE clauses for a small table. */
export function StrideRanges() {
  const [parts, setParts] = useState(4)
  const list = ranges(0, 1000, parts, 999)
  return (
    <VisualFrame id="jdbc-stride">
      {({ reducedMotion }) => (
        <>
          <Slider label="numPartitions" min={2} max={8} value={parts} onChange={setParts} />
          <Scene still={reducedMotion}>
            <Place name="lowerBound 0, upperBound 1000" stack>
              {list.map((r, i) => (
                <Token key={i} id={`q${i}`} rev={r.where} word={`task ${i + 1}`}>
                  WHERE {r.where}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            One step is 1000 / {parts}, so {Math.trunc(1000 / parts)} ids. The first query has no
            lower end and also takes NULLs; the last one has no upper end.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the loop over the pages, one raw file for each answer. */
export function PageLoop() {
  const sim = useSim(PULL)
  const { landed, next, calls } = sim.state
  return (
    <VisualFrame id="rest-page-loop">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Loop in the notebook" kind="process" stack>
                <Token
                  id="url"
                  rev={String(next)}
                  state={next === null ? 'idle' : 'waiting'}
                  word=""
                >
                  url = {next === null ? 'None' : `.../tickets, page ${next}`}
                </Token>
                <Token id="calls" rev={calls}>
                  API calls so far: {calls}
                </Token>
              </Place>
              <Place name="Volume raw/tickets" kind="store" stack empty="no files">
                {PAGES.slice(0, landed).map((n, i) => (
                  <Token key={i} id={`page-${i}`} from="url" state="idle" word={`${n} tickets`}>
                    page-000{i}.json
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<PagesState, PagesEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Get the next page', event: { type: 'get' } },
              { label: 'The API says: too many requests', event: { type: 'limit' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: who is the client, and whose driver it needs. */
export function DriverDirection() {
  const [id, setId] = useState<Direction>('oracle')
  const d = DIRECTIONS[id]
  return (
    <VisualFrame id="jdbc-driver-direction">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Task"
            options={(Object.keys(DIRECTIONS) as Direction[]).map((value) => ({
              value,
              label: DIRECTIONS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Starts the connection" kind="process">
                <Token id="from" rev={d.from}>
                  {d.from}
                </Token>
              </Place>
              <Place name="Driver on that side">
                <Token id="driver" rev={d.driver} state="active" word="needed">
                  {d.driver}
                </Token>
              </Place>
              <Place name="Answers" kind="store">
                <Token id="to" rev={d.to}>
                  {d.to}
                </Token>
              </Place>
            </Scene>
          </div>
          <Say>{d.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}
