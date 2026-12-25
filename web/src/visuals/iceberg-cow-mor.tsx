import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  filesOpened,
  isDangling,
  MACHINES,
  merged,
  type DataFile,
  type DeleteFile,
  type Mode,
  type TableState,
} from './models/iceberg-cow-mor'
import {
  keyOf,
  COMPACT,
  DELETE_KINDS,
  MERGE,
  REWRITE,
  type CompactEvent,
  type CompactState,
  type DeleteKind,
  type MergeEvent,
  type MergeState,
  type WriteMode,
} from './models/iceberg-row-views'
import { PredictOnce } from './predict-once'

const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'cow', label: 'Copy-on-write' },
  { value: 'pos', label: 'Merge-on-read, Spark' },
  { value: 'eq', label: 'Merge-on-read, Flink' },
]

function DataToken({ s, file, isNew }: { s: TableState; file: DataFile; isNew: boolean }) {
  return (
    <Token id={file.name} {...(isNew && { state: 'new' })}>
      <strong>{file.name}</strong>
      {merged(s, file).map(({ row, pos, live }) => (
        <span key={pos}>
          <br />
          {pos}: order {row.id}, {live ? row.status : <strong>deleted</strong>}
        </span>
      ))}
    </Token>
  )
}

function DeleteToken({ s, file, isNew }: { s: TableState; file: DeleteFile; isNew: boolean }) {
  const unused = isDangling(s, file)
  return (
    <Token
      id={file.name}
      {...(unused
        ? { state: 'stale', word: 'data file is gone' }
        : isNew
          ? { state: 'new' as const }
          : {})}
    >
      <strong>{file.name}</strong>:{' '}
      {file.kind === 'pos'
        ? `${file.file}, ${file.positions.length === 1 ? 'position' : 'positions'} ${file.positions.join(', ')}`
        : `order_id ${file.ids.join(' and ')}, in files before snapshot ${file.seq}`}
    </Token>
  )
}

function TableScene({
  s,
  before,
  still,
}: {
  s: TableState
  before: TableState | null
  still: boolean
}) {
  const isNew = (kind: 'data' | 'deletes', name: string) =>
    before !== null && !before[kind].some((f) => f.name === name)
  return (
    <Scene still={still}>
      <Place name="Data files" word={`snapshot ${s.snapshot}`} kind="store">
        {s.data.map((f) => (
          <DataToken key={f.name} s={s} file={f} isNew={isNew('data', f.name)} />
        ))}
      </Place>
      <Place
        name="Delete files"
        word={`snapshot ${s.snapshot}`}
        kind="store"
        stack
        empty={s.mode === 'cow' ? 'copy-on-write never writes any' : 'none'}
      >
        {s.deletes.map((f) => (
          <DeleteToken key={f.name} s={s} file={f} isNew={isNew('deletes', f.name)} />
        ))}
      </Place>
      <div className="boxes">
        <Place name="Files only older snapshots list" kind="store" empty="none">
          {s.old.map((name) => (
            <Token key={name} id={name} state="stale" word="">
              {name}
            </Token>
          ))}
        </Place>
        <Place name="Query" kind="process" empty="not run on this snapshot">
          {s.read && (
            <Token id="read" rev={s.snapshot} state="active" word="done">
              opened {s.read.files} files, returned {s.read.rows} orders
            </Token>
          )}
        </Place>
      </div>
    </Scene>
  )
}

function Simulation({ mode, still }: { mode: Mode; still: boolean }) {
  const sim = useSim(MACHINES[mode])
  const { s } = sim.state
  const { lines, current } = code(s)
  const flink = mode === 'eq'
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="What runs (shortened)" lines={lines} current={current} />
          <div className="readouts">
            <Readout value={String(s.last?.rows ?? 0)} label="rows written by the last step" />
            <Readout value={String(filesOpened(s))} label="files a full read opens" />
          </div>
          <p className="viz__note">
            Drawn small: a real 512 MB file holds millions of rows. With format v3, Spark writes
            deletion vectors instead of position delete files.
          </p>
        </>
      }
    >
      <TableScene s={s} before={sim.before?.s ?? null} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label={flink ? 'Flink writes' : 'Spark writes'}
        actions={[
          { label: `${flink ? 'Upsert' : 'Update'} orders 2 and 7`, event: { type: 'update' } },
          { label: 'Delete order 5', event: { type: 'delete' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Read and maintain"
        actions={[
          { label: 'Read the table', event: { type: 'read' } },
          { label: 'Compact data files', event: { type: 'compact' } },
          ...(mode === 'pos'
            ? [{ label: 'Clean up delete files', event: { type: 'compact-deletes' as const } }]
            : []),
        ]}
      />
    </SimColumns>
  )
}

export default function IcebergCowMor() {
  const [mode, setMode] = useState<Mode>('cow')
  return (
    <VisualFrame id="iceberg-cow-mor">
      {({ reducedMotion }) => (
        <>
          <Choice label="Write mode" options={MODES} value={mode} onChange={setMode} />
          <Simulation key={mode} mode={mode} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const WRITE_MODES: readonly { value: WriteMode; label: string }[] = [
  { value: 'cow', label: 'Copy-on-write' },
  { value: 'mor', label: 'Merge-on-read' },
]

/** Learn step 1: the same DELETE of one row, written in each mode. */
export function RewriteOrRecord() {
  const [mode, setMode] = useState<WriteMode>('cow')
  const { added, written, read } = REWRITE[mode]
  return (
    <VisualFrame id="iceberg-rewrite-or-record">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="DELETE one order, with write.delete.mode"
            options={WRITE_MODES}
            value={mode}
            onChange={setMode}
          />
          <div className="sim-columns">
            <Scene still={reducedMotion}>
              <Place name="Files in object storage" kind="store" stack>
                <Token
                  id="data-1"
                  {...(mode === 'cow'
                    ? { state: 'stale', word: 'not in the new snapshot' }
                    : { word: 'still in the table' })}
                >
                  data-1: 4,000,000 rows, 512 MB
                </Token>
                <Token id={added} from="data-1" state="new" word={`new, ${written}`}>
                  {added}
                </Token>
              </Place>
            </Scene>
          </div>
          <p className="viz__note" aria-live="polite">
            The commit writes {written}. The next query opens {read}. Example sizes.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const KINDS: readonly { value: DeleteKind; label: string }[] = [
  { value: 'position', label: 'Position deletes' },
  { value: 'vector', label: 'Deletion vector' },
  { value: 'equality', label: 'Equality deletes' },
]

/** Learn step 2: open each kind of delete and see what a reader has to do with it. */
export function DeleteFileKinds() {
  const [kind, setKind] = useState<DeleteKind>('position')
  const { file, lines, writer, reader } = DELETE_KINDS[kind]
  return (
    <VisualFrame id="iceberg-delete-kinds">
      {() => (
        <>
          <Choice label="Look inside" options={KINDS} value={kind} onChange={setKind} />
          <CodePanel label={file} lines={lines} />
          <div aria-live="polite">
            <p className="viz__note">{writer}</p>
            <p className="viz__note">{reader}</p>
          </div>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a duplicate key in the source stops the whole MERGE. */
export function MergeUpsert() {
  const sim = useSim(MERGE)
  const { source, target, on, result } = sim.state
  const failed = result && 'failed' in result ? result.failed : null
  const done = result && 'updated' in result ? result : null
  return (
    <VisualFrame id="iceberg-merge-upsert">
      {({ reducedMotion }) => (
        <>
          <CodePanel
            label="Spark SQL (shortened)"
            lines={[
              'MERGE INTO stock t USING counts c',
              'ON t.sku = c.sku',
              ...(on === 'both' ? ['  AND t.warehouse = c.warehouse'] : []),
            ]}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Source: counts" stack>
                {source.map((r) => (
                  <Token
                    key={keyOf(r)}
                    id={`source-${keyOf(r)}`}
                    {...(failed === r.sku && { state: 'failed', word: 'two for one row' })}
                  >
                    {keyOf(r)}: {r.pieces}
                  </Token>
                ))}
              </Place>
              <Place
                name="Target: stock"
                kind="store"
                stack
                {...(failed !== null && { word: 'unchanged' })}
              >
                {target.map((t) => (
                  <Token
                    key={keyOf(t)}
                    id={`target-${keyOf(t)}`}
                    rev={t.pieces}
                    {...(done?.updated.includes(keyOf(t)) && { state: 'new', word: 'updated' })}
                    {...(done?.inserted.includes(keyOf(t)) && { state: 'new', word: 'inserted' })}
                  >
                    {keyOf(t)}: {t.pieces}
                  </Token>
                ))}
              </Place>
            </Scene>
          </div>
          <MiniSim<MergeState, MergeEvent>
            sim={sim}
            label="Run"
            actions={[
              { label: 'MERGE', event: { type: 'merge' } },
              { label: 'Compare the warehouse too', event: { type: 'on' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: compaction is one more commit, so a running query does not notice. */
export function CompactionSwap() {
  const sim = useSim(COMPACT)
  const { small, big, query, replaced } = sim.state
  return (
    <VisualFrame id="iceberg-compaction">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Current snapshot lists" kind="store" stack>
              {small > 0 && (
                <Token id="small" rev={small}>
                  {small} files of 2 MB
                </Token>
              )}
              {big.map((mb, i) => (
                <Token key={i} id={`big-${i}`} from="small">
                  1 file of {mb} MB
                </Token>
              ))}
            </Place>
            <div className="boxes">
              <Place name="Only older snapshots list" kind="store" empty="nothing yet">
                {replaced > 0 && (
                  <Token id="replaced" rev={replaced} from="small" state="stale" word="">
                    {replaced} files of 2 MB
                  </Token>
                )}
              </Place>
              <Place name="Query" kind="process" empty="not started">
                {query !== null && <Token id="query">reads {query} files</Token>}
              </Place>
            </div>
          </Scene>
          <MiniSim<CompactState, CompactEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Start a query', event: { type: 'query' } },
              { label: 'Compact', event: { type: 'compact' } },
              { label: 'Flink writes for an hour', event: { type: 'commit' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
