import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  inferred,
  looked,
  lostCoupon,
  MACHINES,
  ONCE,
  rescued,
  RETRY,
  waiting,
  type Infer,
  type LoaderState,
  type Mode,
  type OnceEvent,
  type OnceState,
} from './models/auto-loader-schema'
import { PredictOnce } from './predict-once'

const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'addNewColumns', label: 'addNewColumns' },
  { value: 'rescue', label: 'rescue' },
  { value: 'failOnNewColumns', label: 'failOnNewColumns' },
  { value: 'none', label: 'none (schema given)' },
]

const STOPPED = {
  saved: 'UnknownFieldException, coupon is saved',
  refused: 'UnknownFieldException, nothing is saved',
  table: 'the table has no column coupon',
} as const

function LoaderScene({
  s,
  before,
  still,
}: {
  s: LoaderState
  before: LoaderState | null
  still: boolean
}) {
  return (
    <Scene still={still}>
      <div className="boxes boxes--3">
        <Place name="Source folder" kind="store" stack>
          {s.folder.map((f) => (
            <Token
              key={f}
              id={f}
              {...(s.loaded.includes(f)
                ? { word: 'loaded' }
                : { state: 'waiting', word: 'not loaded' })}
            >
              {f}
            </Token>
          ))}
        </Place>
        <Place
          name="Stream"
          kind="process"
          {...(s.stopped ? { state: 'failed', word: 'stopped' } : { word: 'ready' })}
          empty="no error"
        >
          {s.stopped && (
            <Token id="error" rev={s.failures} state="failed" word="">
              {STOPPED[s.stopped]}
            </Token>
          )}
        </Place>
        <Place name="Checkpoint" kind="store" empty="no file recorded">
          {s.loaded.map((f) => (
            <Token key={f} id={`seen-${f}`} from={f}>
              {f}
            </Token>
          ))}
        </Place>
      </div>
      <Place
        name={s.mode === 'none' ? 'Schema in your code' : 'Schema location, _schemas'}
        kind="store"
        stack
      >
        {s.schemas.map((columns, v) => (
          <Token
            key={v}
            id={`schema-${v}`}
            {...(v < s.schemas.length - 1
              ? { state: 'stale', word: 'old' }
              : v > 0 && before && before.schemas.length <= v
                ? { state: 'new' }
                : { word: 'in use' })}
          >
            version {v}: {columns.join(', ')}
          </Token>
        ))}
      </Place>
      <Place name="Table bronze.orders" kind="store" stack empty="created by the first load">
        {s.rows.map((f) => {
          const kept = rescued(s, f)
          const lost = f.row.coupon && !s.columns.includes('coupon') && !kept
          return (
            <Token
              key={f.name}
              id={`row-${f.name}`}
              from={f.name}
              rev={s.columns.length}
              {...(lost
                ? { state: 'failed', word: 'coupon is lost' }
                : kept
                  ? { state: 'waiting', word: 'rescued' }
                  : before && !before.rows.includes(f) && { state: 'new' })}
            >
              {s.columns
                .filter((c) => c !== '_rescued_data')
                .map((c) => `${c} ${f.row[c] ?? 'NULL'}`)
                .join(', ')}
              {kept && (
                <>
                  <br />
                  _rescued_data {kept}
                </>
              )}
            </Token>
          )
        })}
      </Place>
    </Scene>
  )
}

function LoaderSim({ mode, still }: { mode: Mode; still: boolean }) {
  const sim = useSim(MACHINES[mode])
  const { s } = sim.state
  const lost = lostCoupon(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="The stream" lines={code(s)} />
          <div className="readouts">
            <Readout value={String(s.rows.length)} label="orders in bronze" />
            <Readout
              value={String(waiting(s).length)}
              label="files not loaded"
              tone={s.stopped ? 'bad' : 'neutral'}
            />
            <Readout value={String(lost)} label="coupons lost" tone={lost > 0 ? 'bad' : 'good'} />
          </div>
          <p className="viz__note">
            Example: one order in a file. src is the source folder; p is the folder for both the
            checkpoint and the schema.
          </p>
        </>
      }
    >
      <LoaderScene s={s} before={sim.before?.s ?? null} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Act"
        actions={[
          { label: 'Land the next file', event: { type: 'land' } },
          { label: s.stopped ? 'Restart the stream' : 'Run the stream', event: { type: 'run' } },
        ]}
      />
      {(mode === 'failOnNewColumns' || mode === 'none') && (
        <SimActions
          sim={sim}
          label="A person steps in"
          actions={[
            { label: 'Add coupon to the schema', event: { type: 'schema' } },
            ...(mode === 'none'
              ? []
              : [{ label: 'Remove the file', event: { type: 'remove' } as const }]),
          ]}
        />
      )}
      {mode !== 'rescue' && (
        <SimActions
          sim={sim}
          label="Break it"
          actions={[
            {
              label: s.merge ? 'Write without mergeSchema' : 'Write with mergeSchema',
              event: { type: 'merge' },
            },
          ]}
        />
      )}
    </SimColumns>
  )
}

export default function AutoLoaderSchema() {
  const [mode, setMode] = useState<Mode>('addNewColumns')
  return (
    <VisualFrame id="auto-loader-schema">
      {({ reducedMotion }) => (
        <>
          <Choice label="Schema evolution mode" options={MODES} value={mode} onChange={setMode} />
          <LoaderSim key={mode} mode={mode} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the checkpoint makes each file count once. */
export function LoadOnce() {
  const sim = useSim(ONCE)
  const { folder, loaded } = sim.state
  return (
    <VisualFrame id="auto-loader-once">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Folder raw/orders" kind="store">
              {Array.from({ length: folder }, (_, i) => (
                <Token
                  key={i}
                  id={`f${i}`}
                  {...(i < loaded
                    ? { word: 'in the checkpoint' }
                    : { state: 'waiting', word: 'new' })}
                >
                  {i + 1}.json
                </Token>
              ))}
            </Place>
            <Place name="Table bronze.orders" kind="store">
              <Token id="rows" rev={loaded}>
                orders from {loaded} files
              </Token>
            </Place>
          </Scene>
          <MiniSim<OnceState, OnceEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Run (availableNow)', event: { type: 'run' } },
              { label: 'Run dies halfway', event: { type: 'fail' } },
              { label: 'Land 2 files', event: { type: 'land' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const FRESH = 20

/** Learn step 2: how much each mode looks at to find 20 new files. */
export function FileDetection() {
  const [inFolder, setInFolder] = useState(1000)
  const [mode, setMode] = useState<'listing' | 'events'>('listing')
  const n = looked(mode, inFolder, FRESH)
  return (
    <VisualFrame id="auto-loader-detection">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="File detection"
              options={[
                { value: 'listing', label: 'directory listing' },
                { value: 'events', label: 'file events' },
              ]}
              value={mode}
              onChange={setMode}
            />
            <Slider
              label="Old files in the folder"
              min={0}
              max={5000}
              step={500}
              value={inFolder}
              onChange={setInFolder}
              format={(x) => x.toLocaleString('en-US')}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name={mode === 'listing' ? 'Names in the listing' : 'Events since the last run'}>
              <Token
                id="old"
                {...(mode === 'listing'
                  ? { state: 'active', word: 'looked at, then skipped' }
                  : { state: 'stale', word: 'not looked at' })}
              >
                {inFolder.toLocaleString('en-US')} old files
              </Token>
              <Token id="new" state="new" word="found">
                {FRESH} new files
              </Token>
            </Place>
          </Scene>
          <Say>
            To find {FRESH} new files, Auto Loader looks at {n.toLocaleString('en-US')}{' '}
            {mode === 'listing' ? 'names' : 'events'}. The files that load are the same.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: one record, three ways to type it, and a value that does not fit. */
export function InferredTypes() {
  const [infer, setInfer] = useState<Infer>('default')
  const [bad, setBad] = useState(false)
  const { json, rows, fits } = inferred(infer, bad)
  return (
    <VisualFrame id="auto-loader-types">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Options"
              options={[
                { value: 'default', label: 'none' },
                { value: 'types', label: 'inferColumnTypes' },
                { value: 'hints', label: 'schemaHints "qty INT"' },
              ]}
              value={infer}
              onChange={setInfer}
            />
            <Toggle label="qty arrives as a word" pressed={bad} onChange={setBad} />
          </div>
          <CodePanel label="A new record" lines={json} current={2} />
          <Rows head={['column', 'type', 'value']} rows={rows} />
          <Say>
            {fits
              ? infer === 'default'
                ? 'All columns are strings, so any value fits. You cast later, in silver.'
                : 'The value fits its type, and _rescued_data stays empty.'
              : 'The word does not fit a number. The column is NULL, and the raw value waits in _rescued_data.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the planned stop, with and without retries on the job. */
export function PlannedStop() {
  const [retries, setRetries] = useState<'none' | 'two'>('none')
  const r = RETRY[retries]
  return (
    <VisualFrame id="auto-loader-retries">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Retries on the job task"
            options={[
              { value: 'none', label: '0' },
              { value: 'two', label: '2' },
            ]}
            value={retries}
            onChange={setRetries}
          />
          <Scene still={reducedMotion}>
            <Place name="The night a file brings gift_note" stack>
              {r.attempts.map((a, i) => (
                <Token
                  key={a}
                  id={`attempt-${i}`}
                  {...(i === 0
                    ? { state: 'failed', word: 'stopped' }
                    : { state: 'new', word: 'ok' })}
                >
                  {a}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            The data is ready at <strong>{r.ready}</strong>, because {r.by}. The stop itself is the
            same. Example times.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
