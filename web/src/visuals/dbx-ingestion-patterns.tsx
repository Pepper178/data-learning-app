import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { CheckList, Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  copies,
  doubled,
  duration,
  firstMissing,
  GRANTS,
  LABELS,
  MACHINES,
  MEMORY,
  nightly,
  PATH_PARTS,
  PER_DAY,
  TRIGGERS,
  type Grant,
  type LoadState,
  type MemoryEvent,
  type MemoryState,
  type Pattern,
  type TriggerId,
} from './models/dbx-ingestion-patterns'
import { PredictOnce } from './predict-once'

const PATTERNS = (Object.keys(LABELS) as Pattern[]).map((value) => ({
  value,
  label: LABELS[value],
}))

function LoadScene({ s, still }: { s: LoadState; still: boolean }) {
  const full = s.pattern === 'full'
  return (
    <Scene still={still}>
      <Place name="Folder raw/orders" kind="store" word={`day ${s.day}`}>
        {s.files.map((f) => (
          <Token
            key={f}
            id={f}
            {...(s.lastRead?.includes(f)
              ? { state: 'active', word: 'read now' }
              : s.table.includes(f)
                ? { word: 'read before' }
                : { state: 'waiting', word: 'new' })}
          >
            {f}
          </Token>
        ))}
      </Place>
      <Place
        name={full ? 'Kept between runs' : 'Kept between runs: the checkpoint'}
        kind="store"
        empty={full ? 'nothing' : 'no file listed'}
      >
        {s.remembered.map((f) => (
          <Token key={f} id={`known-${f}`} from={f}>
            {f}
          </Token>
        ))}
      </Place>
      <Place
        name="Table bronze.orders"
        kind="store"
        word={full ? 'overwritten by each run' : 'each run adds rows'}
        empty="no rows"
      >
        {[...new Set(s.table)].map((f) => (
          <Token
            key={f}
            id={`rows-${f}`}
            from={f}
            rev={full ? s.runs : copies(s, f)}
            {...(copies(s, f) > 1 && { state: 'failed', word: `${copies(s, f)} times` })}
          >
            {f}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

function LoadSim({ pattern, still }: { pattern: Pattern; still: boolean }) {
  const sim = useSim(MACHINES[pattern])
  const { s } = sim.state
  const { lines, current } = code(pattern)
  const twice = doubled(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel label={LABELS[pattern]} lines={lines} current={current} />
          <div className="readouts">
            <Readout value={String(s.reads)} label="files read in all runs" />
            <Readout
              value={String(twice)}
              label="extra copies of files"
              tone={twice > 0 ? 'bad' : 'good'}
            />
            <Readout
              value={pattern === 'streaming' ? 'about a minute' : 'the next night'}
              label="new data shows up after"
            />
            <Readout
              value={pattern === 'streaming' ? 'all day' : 'only during a run'}
              label="compute runs"
            />
          </div>
        </>
      }
    >
      <LoadScene s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Act"
        actions={[
          { label: 'Land files of the next day', event: { type: 'land' } },
          {
            label: pattern === 'streaming' ? 'The trigger fires' : 'Run the job',
            event: { type: 'run' },
          },
        ]}
      />
      {pattern !== 'full' && (
        <SimActions
          sim={sim}
          label="Break it"
          actions={[{ label: 'Delete the checkpoint', event: { type: 'forget' } }]}
        />
      )}
    </SimColumns>
  )
}

export default function DbxIngestionPatterns() {
  const [pattern, setPattern] = useState<Pattern>('full')
  return (
    <VisualFrame id="dbx-ingestion-patterns">
      {({ reducedMotion }) => (
        <>
          <Choice label="Pattern" options={PATTERNS} value={pattern} onChange={setPattern} />
          <LoadSim key={pattern} pattern={pattern} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the work of one night as the folder grows. */
export function WorkGrowth() {
  const [day, setDay] = useState(10)
  const { full, incremental } = nightly(day)
  const n = (x: number) => `${x.toLocaleString('en-US')} files`
  return (
    <VisualFrame id="ingest-work-growth">
      {({ reducedMotion }) => (
        <>
          <Slider label="Day" min={1} max={90} value={day} onChange={setDay} />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Full reload reads tonight">
                <Token
                  id="full"
                  {...(day > 1 && { state: 'failed', word: `${full - PER_DAY} old` })}
                >
                  {n(full)}
                </Token>
              </Place>
              <Place name="Incremental load reads tonight">
                <Token id="incremental" state="active" word="all new">
                  {n(incremental)}
                </Token>
              </Place>
            </Scene>
          </div>
          <Say>
            {PER_DAY} files land each day. On day {day} the full reload does {day} time
            {day === 1 ? '' : 's'} the work for the same new data.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one record lives in the table, the other beside it. */
export function TwoMemories() {
  const sim = useSim(MEMORY)
  const s = sim.state
  return (
    <VisualFrame id="ingest-two-memories">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="COPY INTO" kind="store" stack>
                <Token
                  id="copy-table"
                  rev={s.copyRows}
                  {...(s.copyRows === 0 && { state: 'waiting', word: 'empty' })}
                >
                  table: rows of {s.copyRows} files
                </Token>
                <Token id="copy-record" rev={String(s.copyRecord)}>
                  record with the table: {s.copyRecord ? '5 files' : 'empty'}
                </Token>
              </Place>
              <Place name="Auto Loader" kind="store" stack>
                <Token
                  id="auto-table"
                  rev={s.autoRows}
                  {...(s.autoRows === 0 && { state: 'waiting', word: 'empty' })}
                >
                  table: rows of {s.autoRows} files
                </Token>
                <Token id="checkpoint">checkpoint folder: 5 files</Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<MemoryState, MemoryEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Drop and create the tables', event: { type: 'recreate' } },
              { label: 'Run both loads', event: { type: 'run' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: what the trigger costs and what it gives. */
export function TriggerCost() {
  const [id, setId] = useState<TriggerId>('hourly')
  const t = TRIGGERS[id]
  return (
    <VisualFrame id="ingest-trigger-cost">
      {() => (
        <>
          <Choice
            label="Trigger"
            options={(Object.keys(TRIGGERS) as TriggerId[]).map((value) => ({
              value,
              label: TRIGGERS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="readouts">
            <Readout value={duration(t.minutes)} label="compute runs each day" />
            <Readout value={t.wait} label="a new file waits" />
          </div>
          <Say>
            Example: one run takes 5 minutes, start and stop included. The checkpoint works the same
            way in all three, so no file is read twice.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the parts of a volume path and the privileges an upload needs. */
export function VolumePath() {
  const [granted, setGranted] = useState<ReadonlySet<Grant>>(new Set<Grant>(['WRITE VOLUME']))
  const missing = firstMissing(granted)
  return (
    <VisualFrame id="volume-path">
      {() => (
        <>
          <Rows
            head={['Part', 'What it is', 'To upload you need']}
            rows={PATH_PARTS.map((p) => [p.part, p.is, p.needs])}
          />
          <CheckList<Grant>
            label="Privileges of Linh"
            options={GRANTS}
            value={granted}
            onChange={setGranted}
          />
          <Say>
            {missing
              ? `The upload is refused: ${missing} is missing. All three are needed, each on its own level.`
              : 'The upload works. The file is now at /Volumes/main/raw/uploads/stores/hanoi.csv.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
