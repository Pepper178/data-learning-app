// The small views of the lesson "Lakeflow Connect connectors".
import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  CDC,
  CHORES,
  QUERIES,
  scd,
  STATUS,
  TOTAL_ROWS,
  WAYS,
  type CdcEvent,
  type CdcState,
  type Chore,
  type QueryId,
  type ScdEvent,
  type ScdState,
  type Way,
} from './models/dbx-connect-views'

/** Learn step 1: chores move between Databricks and you. */
export function WhoDoesWhat() {
  const [id, setId] = useState<Way>('managed')
  const way = WAYS[id]
  const isYours = (c: Chore) => (way.yours as readonly Chore[]).includes(c)
  const chore = (c: Chore) => (
    <Token key={c} id={c}>
      {c}
    </Token>
  )
  return (
    <VisualFrame id="connector-who-does">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Way to load"
            options={(Object.keys(WAYS) as Way[]).map((value) => ({
              value,
              label: WAYS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Databricks does" stack empty="nothing from this list">
                {CHORES.filter((c) => !isYours(c)).map(chore)}
              </Place>
              <Place name="You do" stack>
                {CHORES.filter(isYours).map(chore)}
              </Place>
            </Scene>
          </div>
          <Say>{way.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a change on its way through gateway, volume and pipeline. */
export function CdcPath() {
  const sim = useSim(CDC)
  const s = sim.state
  return (
    <VisualFrame id="connector-cdc-path">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="SQL Server" kind="store">
                <Token id="source" rev={s.source}>
                  order 7: {STATUS[s.source]}
                </Token>
              </Place>
              <Place
                name="Ingestion gateway"
                kind="process"
                {...(s.gateway
                  ? { word: 'always on' }
                  : { state: 'failed' as const, word: 'stopped' })}
              >
                <span className="box__empty">
                  {s.gateway ? 'reads the change log' : 'reads nothing'}
                </span>
              </Place>
              <Place name="Staging volume" kind="store" empty="no changes yet">
                {STATUS.slice(1, s.staged + 1).map((status, i) => (
                  <Token
                    key={status}
                    id={`change-${status}`}
                    from="source"
                    {...(i + 1 > s.table
                      ? { state: 'new', word: 'to apply' }
                      : { state: 'stale', word: 'applied' })}
                  >
                    {status}
                  </Token>
                ))}
              </Place>
              <Place name="Streaming table" kind="store">
                <Token
                  id="table"
                  rev={s.table}
                  from={`change-${STATUS[s.table]}`}
                  {...(s.table < s.source && { state: 'waiting', word: 'behind' })}
                >
                  order 7: {STATUS[s.table]}
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<CdcState, CdcEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Change order 7', event: { type: 'change' } },
              { label: 'Run the pipeline', event: { type: 'run' } },
              {
                label: s.gateway ? 'Stop the gateway' : 'Start the gateway',
                event: { type: 'gateway' },
              },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const SCD = { off: scd(false), on: scd(true) }

function History({ mode }: { mode: 'off' | 'on' }) {
  const sim = useSim(SCD[mode])
  const { rows, history } = sim.state
  return (
    <>
      <Rows
        head={history ? ['customer', 'city', 'start', 'end'] : ['customer', 'city']}
        rows={
          rows.length === 0
            ? [['no row', '']]
            : rows.map((r) => ['42', r.city, ...(history ? [r.from, r.until ?? 'NULL'] : [])])
        }
      />
      {history && (
        <p className="viz__note">
          The connector names these columns __START_AT and __END_AT. Only the date is shown here.
        </p>
      )}
      <MiniSim<ScdState, ScdEvent>
        sim={sim}
        label="In the source"
        actions={[
          { label: 'Customer 42 moves', event: { type: 'move' } },
          { label: 'Customer 42 is deleted', event: { type: 'delete' } },
        ]}
      />
    </>
  )
}

/** Learn step 3: the destination table without and with history. */
export function ScdHistory() {
  const [mode, setMode] = useState<'off' | 'on'>('off')
  return (
    <VisualFrame id="connector-scd-history">
      {() => (
        <>
          <Choice
            label="History tracking"
            options={[
              { value: 'off', label: 'off (type 1)' },
              { value: 'on', label: 'on (type 2)' },
            ]}
            value={mode}
            onChange={setMode}
          />
          <History key={mode} mode={mode} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: what is pushed down to the source, and how many rows travel. */
export function Pushdown() {
  const [id, setId] = useState<QueryId>('filter')
  const q = QUERIES[id]
  return (
    <VisualFrame id="federation-pushdown">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Question"
            options={(Object.keys(QUERIES) as QueryId[]).map((value) => ({
              value,
              label: QUERIES[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <CodePanel label="Your query on the foreign catalog erp" lines={q.yours} />
          <Scene still={reducedMotion}>
            <Place name="PostgreSQL runs" kind="store">
              <Token id="sent" rev={id}>
                {q.sent}
              </Token>
            </Place>
          </Scene>
          <div className="readouts">
            <Readout
              value={q.rows.toLocaleString('en-US')}
              label={`of ${TOTAL_ROWS.toLocaleString('en-US')} rows travel to Databricks`}
              tone={q.rows === TOTAL_ROWS ? 'bad' : 'good'}
            />
          </div>
          <Say>{q.note} Example numbers.</Say>
        </>
      )}
    </VisualFrame>
  )
}
