import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  actionOf,
  code,
  count,
  currentLines,
  currentSnapshot,
  MACHINES,
  NEW_FILES,
  orphans,
  statusOf,
  visibleFiles,
  WRITERS,
  type AnyFile,
  type CommitState,
  type FileStatus,
  type Level,
  type Phase,
  type Scenario,
  type Writer,
} from './models/iceberg-commit'

const SCENARIOS: readonly { value: Scenario; label: string }[] = [
  { value: 'one', label: 'One writer' },
  { value: 'race', label: 'Two writers race' },
]

const LEVELS: readonly { level: Level; name: string }[] = [
  { level: 'metadata', name: 'metadata.json files' },
  { level: 'list', name: 'Manifest lists' },
  { level: 'manifest', name: 'Manifests' },
  { level: 'data', name: 'Data files' },
]

const FILE_STATE: Record<FileStatus, { state: PartState; word?: string }> = {
  'in-table': { state: 'idle' },
  previous: { state: 'stale', word: 'previous version' },
  pending: { state: 'waiting', word: 'not in table yet' },
  refused: { state: 'stale', word: 'refused' },
  orphan: { state: 'stale', word: 'orphan' },
}

function FileToken({ s, file, isNew }: { s: CommitState; file: AnyFile; isNew: boolean }) {
  const look = isNew ? { state: 'new' as const, word: 'new, not in table yet' } : undefined
  return (
    <Token
      id={file.name}
      {...(file.by && { from: `writer-${file.by}` })}
      {...(look ?? FILE_STATE[statusOf(s, file)])}
    >
      {file.level === 'data' ? (
        <strong>
          {file.count.toLocaleString('en-US')} Parquet files{file.by && ` from ${file.by}`}
        </strong>
      ) : (
        <strong>{file.name}</strong>
      )}
      {file.level === 'metadata' && (
        <>
          <br />
          current snapshot {file.snapshots.at(-1)?.id}
          <br />→ {file.snapshots.at(-1)?.list}
        </>
      )}
      {file.level === 'list' && (
        <>
          <br />→ {file.refs.join(', ')}
        </>
      )}
      {file.level === 'manifest' && (
        <>
          <br />→ {file.by ? `${NEW_FILES[file.by]} files from ${file.by}` : '2,400 files'}
        </>
      )}
    </Token>
  )
}

const PHASE: Record<Phase, { state: PartState; word?: string }> = {
  ready: { state: 'idle' },
  data: { state: 'active', word: 'writing' },
  manifest: { state: 'active', word: 'writing' },
  list: { state: 'active', word: 'writing' },
  metadata: { state: 'waiting', word: 'ready to swap' },
  refused: { state: 'failed', word: 'swap refused' },
  committed: { state: 'idle', word: 'committed' },
  killed: { state: 'failed', word: 'killed' },
}

function WriterPlace({ s, name }: { s: CommitState; name: Writer }) {
  const w = s.writers[name]
  if (!w) return null
  const look = PHASE[w.phase]
  return (
    <Place
      name={`Writer ${name}`}
      kind="process"
      stack
      {...(look.state === 'active' && s.acting !== name ? { word: 'between steps' } : look)}
    >
      <Token id={`writer-${name}`}>appends {NEW_FILES[name]} files</Token>
      {w.base && (
        <Token id={`base-${name}`} rev={w.base} from="pointer">
          built on {w.base}
        </Token>
      )}
    </Place>
  )
}

/** Processes above; below them what they share: one pointer and a tree of files. */
function CommitScene({
  s,
  before,
  still,
}: {
  s: CommitState
  before: CommitState | null
  still: boolean
}) {
  const { running, results } = s.query
  const isNew = (f: AnyFile) => before !== null && !before.files.some((b) => b.name === f.name)
  return (
    <Scene still={still}>
      <div className="boxes">
        {WRITERS.map((name) => (
          <WriterPlace key={name} s={s} name={name} />
        ))}
        <Place
          name="Query"
          kind="process"
          stack
          empty="not started"
          {...(running && { word: 'running' })}
        >
          {results.map((n, i) => (
            <Token key={i} id={`result-${i}`} from="query">
              finished, read {count(n)}
            </Token>
          ))}
          {running && (
            <Token id="query" rev={running} from="pointer">
              snapshot {currentSnapshot(s, running).id}, {count(visibleFiles(s, running))}
            </Token>
          )}
        </Place>
      </div>
      <Place name="Catalog" kind="store">
        <Token id="pointer" rev={s.pointer} from={s.pointer}>
          orders → <strong>{s.pointer}</strong>
        </Token>
      </Place>
      <p className="viz__stage">Object storage</p>
      <div className="boxes">
        {LEVELS.map(({ level, name }) => (
          <Place key={level} name={name} kind="store" stack>
            {s.files
              .filter((f) => f.level === level)
              .map((f) => (
                <FileToken key={f.name} s={s} file={f} isNew={isNew(f)} />
              ))}
          </Place>
        ))}
      </div>
    </Scene>
  )
}

function facts(s: CommitState): Fact[] {
  return [
    { name: 'Catalog pointer', value: s.pointer },
    { name: 'Current snapshot', value: String(currentSnapshot(s).id) },
    ...WRITERS.flatMap((name) => {
      const w = s.writers[name]
      return w ? [{ name: `Writer ${name} expects`, value: w.base ?? 'not loaded yet' }] : []
    }),
  ]
}

function Simulation({ scenario, still }: { scenario: Scenario; still: boolean }) {
  const sim = useSim(MACHINES[scenario])
  const s = sim.state
  const lost = orphans(s)
  const writers = WRITERS.flatMap((name) => {
    const w = s.writers[name]
    return w ? [{ name, w }] : []
  })

  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="What runs (shortened)"
            lines={code(s)}
            current={currentLines(sim.event, s)}
          />
          <Inspector
            label="Commit internals"
            facts={facts(s)}
            before={sim.before && facts(sim.before)}
          />
          <div className="readouts">
            <Readout
              value={visibleFiles(s).toLocaleString('en-US')}
              label="data files a new query reads"
            />
            <Readout value={String(lost)} label="orphan files in storage" />
          </div>
          <p className="viz__note">
            Example values and short names. Real names contain a UUID, such as
            00004-&lt;uuid&gt;.metadata.json.
          </p>
        </>
      }
    >
      <CommitScene s={s} before={sim.before} still={still} />
      <SimPlayer sim={sim} />
      {s.question && (
        <Predict
          key={s.question.writer}
          question={s.question.text}
          options={s.question.options}
          answer={s.question.answer}
          prediction={s.question.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.question.revealed}
          why={s.question.why}
        />
      )}
      <SimActions
        sim={sim}
        label="Break it"
        actions={writers.map(({ name }) => ({
          label: `Kill writer ${name}`,
          event: { type: 'kill' as const, writer: name },
        }))}
      />
      {writers.map(({ name, w }) => (
        <SimActions
          key={name}
          sim={sim}
          label={`Writer ${name}`}
          actions={[{ label: `${name}: ${actionOf(w)}`, event: { type: 'advance', writer: name } }]}
        />
      ))}
      <SimActions
        sim={sim}
        label="Reader"
        actions={[
          { label: 'Start a query', event: { type: 'start-query' } },
          { label: 'Finish the query', event: { type: 'finish-query' } },
        ]}
      />
    </SimColumns>
  )
}

export default function IcebergCommit() {
  const [scenario, setScenario] = useState<Scenario>('one')
  return (
    <VisualFrame id="iceberg-commit">
      {({ reducedMotion }) => (
        <>
          <Choice label="Scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />
          <Simulation key={scenario} scenario={scenario} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}
