import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  MACHINE,
  readable,
  RECOVERY,
  ROLLBACK,
  type Kind,
  type TableState,
} from './models/managed-vs-external'
import {
  DROPPED,
  UPKEEP,
  type DropEvent,
  type DropState,
  type UpkeepEvent,
  type UpkeepState,
} from './models/uc-table-views'
import { PredictOnce } from './predict-once'

const KINDS = [
  { value: 'managed', label: 'Managed' },
  { value: 'external', label: 'External' },
] as const

function Files({ id, what }: { id: string; what: TableState['managed' | 'bucket'] }) {
  if (what === 'none') return null
  return (
    <Token
      id={id}
      rev={what}
      {...(what === 'deleted'
        ? { state: 'failed', word: 'deleted' }
        : what === 'old copy'
          ? { state: 'stale', word: 'not used' }
          : { word: 'kept' })}
    >
      {what === 'old copy' ? 'old copy of the data' : 'data files of orders'}
    </Token>
  )
}

function TableScene({ s, still }: { s: TableState; still: boolean }) {
  return (
    <Scene still={still}>
      <Place name="Unity Catalog" kind="store" stack empty="no table orders">
        {s.entry === 'live' && (
          <Token
            id="entry"
            rev={s.kind}
            {...(readable(s)
              ? { state: 'active', word: 'queries work' }
              : { state: 'failed', word: 'queries fail' })}
          >
            main.sales.orders, {s.kind}
          </Token>
        )}
        {s.entry === 'dropped' && (
          <Token id="entry" rev={s.dropped} state="stale" word="dropped">
            orders, day {s.dropped} of {RECOVERY}
          </Token>
        )}
      </Place>
      <Place name="Managed storage" kind="store" empty="no files">
        {s.managed !== 'none' && <Files id="managed" what={s.managed} />}
      </Place>
      <Place name="Your bucket s3://acme-raw" kind="store" empty="no files">
        {s.bucket !== 'none' && <Files id="bucket" what={s.bucket} />}
      </Place>
    </Scene>
  )
}

export default function ManagedVsExternal() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const sql = code(s)
  return (
    <VisualFrame id="managed-vs-external">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Table type"
              options={KINDS}
              value={s.created}
              onChange={(kind: Kind) => sim.send({ type: 'set', kind })}
            />
          </div>
          <SimColumns side={<CodePanel label="SQL" lines={sql.lines} current={sql.current} />}>
            <TableScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="You"
              actions={[
                { label: 'DROP TABLE', event: { type: 'drop' } },
                { label: 'UNDROP TABLE', event: { type: 'undrop' } },
                { label: 'Wait 4 days', event: { type: 'wait' } },
                { label: 'SET MANAGED', event: { type: 'convert' } },
                { label: 'UNSET MANAGED', event: { type: 'rollback' } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'Delete the bucket files', event: { type: 'erase' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: who changes the files of each table. */
export function TableUpkeep() {
  const sim = useSim(UPKEEP)
  const { optimized, job } = sim.state
  return (
    <VisualFrame id="tables-upkeep">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Managed storage: clicks" kind="store" stack>
                <Token
                  id="clicks"
                  rev={String(optimized)}
                  {...(optimized && { state: 'new', word: 'compacted' })}
                >
                  {optimized ? '1 large file' : '300 small files'}
                </Token>
              </Place>
              <Place name="Your bucket: raw_clicks" kind="store" stack>
                <Token id="raw">300 small files</Token>
                {job && (
                  <Token id="jobfile" state="new" word="added">
                    1 file from another tool
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<UpkeepState, UpkeepEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Predictive optimization runs', event: { type: 'optimize' } },
              { label: 'Another tool writes a file', event: { type: 'write' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: drop an external table and look for it. */
export function DroppedList() {
  const sim = useSim(DROPPED)
  const { dropped, listed } = sim.state
  return (
    <VisualFrame id="tables-dropped-list">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Unity Catalog" kind="store" empty="no table web_logs">
                {!dropped && <Token id="logs">main.web.web_logs, external</Token>}
              </Place>
              <Place name="s3://acme-raw/logs" kind="store">
                <Token id="files">12 files</Token>
              </Place>
            </Scene>
          </div>
          {listed && <Rows head={['tableName', 'tableType']} rows={[['web_logs', 'EXTERNAL']]} />}
          <MiniSim<DropState, DropEvent>
            sim={sim}
            label="Run"
            actions={[
              { label: 'DROP TABLE web_logs', event: { type: 'drop' } },
              { label: 'SHOW TABLES DROPPED', event: { type: 'list' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: what is possible on each day after SET MANAGED. */
export function ConvertDays() {
  const [day, setDay] = useState(3)
  const open = day < ROLLBACK
  return (
    <VisualFrame id="tables-convert-days">
      {({ reducedMotion }) => (
        <>
          <Slider label="Days since SET MANAGED" min={0} max={20} value={day} onChange={setDay} />
          <Scene still={reducedMotion}>
            <Place name="Managed storage" kind="store">
              <Token id="new" state="active" word="in use">
                data of events
              </Token>
            </Place>
            <Place name="Old external location" kind="store">
              <Token
                id="old"
                rev={String(open)}
                {...(open
                  ? { state: 'stale', word: 'kept for rollback' }
                  : { state: 'failed', word: 'deleted' })}
              >
                old data files
              </Token>
            </Place>
          </Scene>
          <Say>
            {open
              ? 'ALTER TABLE ... UNSET MANAGED can still make the table external again.'
              : `After ${ROLLBACK} days there is no rollback. Predictive optimization deletes the old data; without it you run VACUUM.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
