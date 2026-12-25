import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { badLoads, code, MACHINE, ROWS, type CopyState } from './models/copy-into-ledger'
import {
  CSV,
  FILES,
  readCsv,
  REPAIR,
  SCHEMALESS,
  TWICE,
  type RepairEvent,
  type RepairState,
  type SchemaEvent,
  type SchemaState,
  type TwiceEvent,
  type TwiceState,
} from './models/copy-into-views'
import { PredictOnce } from './predict-once'

function CopyScene({ s, still }: { s: CopyState; still: boolean }) {
  const bad = badLoads(s)
  return (
    <Scene still={still}>
      <Place name="Folder raw/payments" kind="store" stack>
        {s.folder.map((f) => (
          <Token
            key={f.name}
            id={`file-${f.name}`}
            rev={String(f.right)}
            {...(s.last?.loaded.includes(f.name)
              ? { state: 'active', word: 'loaded in this run' }
              : s.last?.skipped.includes(f.name)
                ? { state: 'stale', word: 'skipped' }
                : s.ledger.includes(f.name)
                  ? { word: 'name is known' }
                  : { state: 'waiting', word: 'new' })}
          >
            <strong>{f.name}</strong> {f.right ? 'right amounts' : 'wrong amounts'}
          </Token>
        ))}
      </Place>
      <Place
        name="Record of loaded files"
        kind="store"
        empty="empty: every file is new"
        word="kept with the table"
      >
        {s.ledger.map((name) => (
          <Token key={name} id={`known-${name}`} from={`file-${name}`}>
            {name}
          </Token>
        ))}
      </Place>
      <Place name="Table payments" kind="store" stack empty="no rows">
        {s.table.map((l) => (
          <Token
            key={`${l.file}-${l.run}`}
            id={`rows-${l.file}-${l.run}`}
            from={`file-${l.file}`}
            {...(bad.includes(l)
              ? { state: 'failed', word: l.right ? 'loaded twice' : 'wrong amounts' }
              : l.run === s.runs && s.last !== null && { state: 'new' })}
          >
            {ROWS} rows from {l.file}, run {l.run}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function CopyIntoLedger() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const bad = badLoads(s).length * ROWS
  return (
    <VisualFrame id="copy-into-ledger">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="The statement" lines={code(sim.event, s)} />
              <div className="readouts">
                <Readout value={String(s.table.length * ROWS)} label="rows in payments" />
                <Readout
                  value={String(bad)}
                  label="wrong or doubled rows"
                  tone={bad > 0 ? 'bad' : 'good'}
                />
              </div>
              <p className="viz__note">
                Example: 100 rows in a file. Wrong amounts count as wrong rows once a fixed file is
                there. The table keeps a _source_file column, filled at load time.
              </p>
            </>
          }
        >
          <CopyScene s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Run the job"
            actions={[
              { label: 'COPY INTO', event: { type: 'run', kind: 'normal' } },
              { label: 'With force', event: { type: 'run', kind: 'force' } },
              { label: 'Force, only a.csv', event: { type: 'run', kind: 'files' } },
              { label: 'DELETE rows of a.csv', event: { type: 'delete' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="The partner uploads"
            actions={[
              { label: 'c.csv', event: { type: 'land' } },
              { label: 'Fixed, as a.csv', event: { type: 'fix' } },
              { label: 'Fixed, as a-fixed.csv', event: { type: 'rename' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it"
            actions={[
              { label: 'Run dies before its commit', event: { type: 'run', kind: 'crash' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: a second run of COPY INTO and of INSERT INTO. */
export function RunTwice() {
  const sim = useSim(TWICE)
  const { copyRuns, insertRuns } = sim.state
  const rows = FILES * ROWS
  return (
    <VisualFrame id="copy-into-run-twice">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place
                name="Loaded by COPY INTO"
                kind="store"
                stack
                word={`${copyRuns} run${copyRuns === 1 ? '' : 's'}`}
              >
                <Token id="copy">{rows} rows</Token>
                <Token id="record" word="record">
                  {FILES} files loaded
                </Token>
              </Place>
              <Place
                name="Loaded by INSERT INTO"
                kind="store"
                stack
                word={`${insertRuns} run${insertRuns === 1 ? '' : 's'}`}
              >
                <Token
                  id="insert"
                  rev={insertRuns}
                  {...(insertRuns > 1 && { state: 'failed', word: `${insertRuns} copies` })}
                >
                  {rows * insertRuns} rows
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<TwiceState, TwiceEvent>
            sim={sim}
            label="Run again"
            actions={[
              { label: 'COPY INTO', event: { type: 'copy' } },
              { label: 'INSERT INTO ... read_files', event: { type: 'insert' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: format options change what the reader makes of the same text. */
export function FormatOptions() {
  const [header, setHeader] = useState(false)
  const [semicolon, setSemicolon] = useState(false)
  const { head, rows } = readCsv(header, semicolon)
  const right = header && semicolon
  return (
    <VisualFrame id="copy-into-format-options">
      {() => (
        <>
          <CodePanel label="The file, as text" lines={CSV} />
          <div className="controls">
            <Toggle label="'header' = 'true'" pressed={header} onChange={setHeader} />
            <Toggle label="'delimiter' = ';'" pressed={semicolon} onChange={setSemicolon} />
          </div>
          <Rows head={head} rows={rows} />
          <Say>
            {right
              ? 'Now the reader finds two named columns and two rows. COPY_OPTIONS had no part in it: they decide which files load and if the table may change.'
              : `The reader makes ${head.length === 1 ? 'one column' : 'two columns'} and ${rows.length} rows of this file. ${header ? 'The default delimiter is a comma, and there is none.' : 'It takes the header line for data.'}`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a table without columns gets them from the files. */
export function EmptyTable() {
  const sim = useSim(SCHEMALESS)
  const { columns, rows, waiting } = sim.state
  return (
    <VisualFrame id="copy-into-empty-table">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Files to load" kind="store" stack empty="none">
                {waiting.map((header) => (
                  <Token
                    key={header.length}
                    id={`file-${header.length}`}
                    state="waiting"
                    word="new"
                  >
                    {header.join(', ')}
                  </Token>
                ))}
              </Place>
              <Place
                name="Table payments"
                kind="store"
                word={columns === null ? 'does not exist' : `${rows} rows`}
                empty={columns === null ? 'nothing here' : 'no columns'}
              >
                {(columns ?? []).map((c) => (
                  <Token key={c} id={c} from="file-3">
                    {c}
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<SchemaState, SchemaEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'CREATE TABLE, no columns', event: { type: 'create' } },
              { label: 'COPY INTO', event: { type: 'copy' } },
              { label: 'Land a file with currency', event: { type: 'land' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: repair one file; the order of DELETE and force matters. */
export function RepairFile() {
  const sim = useSim(REPAIR)
  const { copies } = sim.state
  return (
    <VisualFrame id="copy-into-repair">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Rows of a.csv in payments" kind="store" stack empty="none">
              {copies.map((c, i) => (
                <Token
                  key={i}
                  id={`copy-${i}`}
                  rev={c}
                  {...(c === 'old'
                    ? { state: 'failed', word: 'wrong' }
                    : copies.length > 1
                      ? { state: 'failed', word: 'beside another copy' }
                      : { state: 'new', word: 'right, once' })}
                >
                  100 {c} rows
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<RepairState, RepairEvent>
            sim={sim}
            label="Run"
            actions={[
              { label: 'DELETE rows of a.csv', event: { type: 'delete' } },
              { label: 'COPY INTO, FILES + force', event: { type: 'force' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
