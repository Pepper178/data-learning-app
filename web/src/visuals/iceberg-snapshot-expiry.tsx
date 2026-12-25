import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  BRANCH,
  CLEANUP,
  formatGb,
  KEEP_DAYS,
  retain,
  ROLLBACK,
  type BranchEvent,
  type BranchState,
  type CleanupEvent,
  type CleanupState,
} from './models/iceberg-history-views'
import {
  code,
  FILE_GB,
  history,
  MACHINE,
  orphans,
  usedBy,
  type DataFile,
  type ExpiryEvent,
  type ExpiryState,
  type Snapshot,
} from './models/iceberg-snapshot-expiry'
import { PredictOnce } from './predict-once'

function SnapshotToken({ s, x, isNew }: { s: ExpiryState; x: Snapshot; isNew: boolean }) {
  const words = [
    ...(x.id === s.main ? ['current'] : history(s).includes(x.id) ? [] : ['rolled back']),
    ...(x.id === s.tag ? ['tag month-end'] : []),
  ]
  return (
    <Token
      id={`snapshot-${x.id}`}
      word={words.join(', ')}
      state={x.id === s.main ? 'active' : isNew ? 'new' : 'idle'}
    >
      <strong>
        Snapshot {x.id}, night {x.night}
      </strong>
      <br />→ {x.files.join(', ')}
    </Token>
  )
}

function FileToken({ s, file }: { s: ExpiryState; file: DataFile }) {
  const by = usedBy(s, file.name)
  const inTable = by.includes(s.main)
  return (
    <Token
      id={file.name}
      {...(by.length === 0
        ? { state: 'failed', word: 'orphan: no snapshot' }
        : inTable
          ? { word: `snapshot ${by.join(', ')}` }
          : { state: 'stale', word: `only snapshot ${by.join(', ')}` })}
    >
      {file.name}
    </Token>
  )
}

function HistoryScene({
  s,
  before,
  still,
}: {
  s: ExpiryState
  before: ExpiryState | null
  still: boolean
}) {
  return (
    <Scene still={still}>
      <Place name="Snapshots in metadata.json" kind="store" stack word={`night ${s.night}`}>
        {s.snapshots.map((x) => (
          <SnapshotToken
            key={x.id}
            s={s}
            x={x}
            isNew={before !== null && !before.snapshots.some((b) => b.id === x.id)}
          />
        ))}
      </Place>
      <Place name="Data files in object storage" kind="store" stack>
        {s.storage.map((f) => (
          <FileToken key={f.name} s={s} file={f} />
        ))}
      </Place>
    </Scene>
  )
}

export default function IcebergSnapshotExpiry() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const { lines, current } = code(sim.event)
  return (
    <VisualFrame id="iceberg-snapshot-expiry">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="Spark SQL (shortened)" lines={lines} current={current} />
              <div className="readouts">
                <Readout value={formatGb(s.storage.length * FILE_GB)} label="in object storage" />
                <Readout
                  value={formatGb(orphans(s).length * FILE_GB)}
                  label="of it in orphan files"
                />
              </div>
              <p className="viz__note">
                Example values: 100 GB per file. Expiry keeps 2 nights here; the default is 5 days.
              </p>
            </>
          }
        >
          <HistoryScene s={s} before={sim.before?.s ?? null} still={reducedMotion} />
          {s.travel && (
            <p className="viz__note">
              VERSION AS OF 1:{' '}
              <strong>
                {s.travel.files === null
                  ? 'failed, the snapshot is gone'
                  : `works, reads ${s.travel.files} files`}
              </strong>
            </p>
          )}
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Next night"
            actions={[
              { label: 'Overwrite east', event: { type: 'load' } },
              { label: 'Append to west', event: { type: 'append' } },
              { label: 'Load crashes', event: { type: 'crash' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Clean up"
            actions={[
              { label: 'Expire snapshots', event: { type: 'expire' } },
              { label: 'Remove orphan files', event: { type: 'orphans' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Go back"
            actions={[
              { label: 'Read snapshot 1', event: { type: 'travel' } },
              { label: 'Roll back one snapshot', event: { type: 'rollback' } },
              { label: 'Tag as month-end', event: { type: 'tag' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: rollback moves one pointer; both snapshots stay complete. */
export function SnapshotRollback() {
  const sim = useSim(ROLLBACK)
  return (
    <VisualFrame id="iceberg-rollback">
      {({ reducedMotion }) => (
        <>
          <HistoryScene s={sim.state} before={sim.before} still={reducedMotion} />
          <MiniSim<ExpiryState, ExpiryEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Roll back one snapshot', event: { type: 'rollback' } },
              { label: 'Load the next night', event: { type: 'load' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a full overwrite every night, with and without expiry. */
export function StorageGrowth() {
  const [nights, setNights] = useState(30)
  const [expire, setExpire] = useState(false)
  const { snapshots, storageGb } = retain(nights, expire)
  return (
    <VisualFrame id="iceberg-storage-growth">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Nightly overwrites of a 200 GB table"
              min={1}
              max={180}
              value={nights}
              onChange={setNights}
              format={(n) => `${n} night${n === 1 ? '' : 's'}`}
            />
            <Toggle label="Expire snapshots daily" pressed={expire} onChange={setExpire} />
          </div>
          <div className="readouts">
            <Readout value={formatGb(storageGb)} label="in object storage" />
            <Readout value="200 GB" label="read by a query" />
            <Readout value={String(snapshots)} label="snapshots to travel to" />
          </div>
          <p className="viz__note" aria-live="polite">
            {expire
              ? `Snapshots older than ${KEEP_DAYS} days go, and the files only they listed go with them.`
              : 'Every night writes 200 GB, and every old snapshot still lists its own 200 GB.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: an age that is too short deletes the files of a running load. */
export function OrphanCleanup() {
  const sim = useSim(CLEANUP)
  const { written, deleted, oldOrphan, committed, read } = sim.state
  return (
    <VisualFrame id="iceberg-orphan-cleanup">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Data files in object storage" kind="store" stack empty="none left">
              {oldOrphan && (
                <Token id="lost-1" state="stale" word="orphan, 7 days old">
                  lost-1
                </Token>
              )}
              {Array.from({ length: written }, (_, i) => i + 1)
                .filter((n) => !deleted.includes(n))
                .map((n) => (
                  <Token
                    key={n}
                    id={`load-${n}`}
                    {...(committed
                      ? { word: 'in the table' }
                      : { state: 'waiting', word: `${50 - n * 10} minutes old` })}
                  >
                    load-{n}
                  </Token>
                ))}
            </Place>
            <div className="boxes">
              <Place
                name="Running load"
                kind="process"
                empty="has ended"
                {...(committed && { word: 'committed' })}
              >
                {!committed && <Token id="plan">will commit load-1, load-2, load-3</Token>}
              </Place>
              <Place name="Query on the table" kind="process" empty="does not see the load yet">
                {read && (
                  <Token
                    id="read"
                    rev={read}
                    {...(read === 'failed'
                      ? { state: 'failed', word: 'file not found' }
                      : { word: 'works' })}
                  >
                    reads load-1, load-2, load-3
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<CleanupState, CleanupEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Clean up: older than 3 days', event: { type: 'clean-days' } },
              { label: 'Clean up: older than 1 minute', event: { type: 'clean-minute' } },
              { label: 'The load commits', event: { type: 'commit' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: publish a checked branch by moving main along it. */
export function BranchPublish() {
  const sim = useSim(BRANCH)
  const { main, audit, outcome } = sim.state
  const branches = [
    { name: 'main', ids: main, reader: 'dashboards read this' },
    { name: 'audit', ids: audit, reader: 'checks read this' },
  ]
  return (
    <VisualFrame id="iceberg-branch-publish">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            {branches.map(({ name, ids, reader }) => (
              <Place key={name} name={`Branch ${name}`} kind="store" word={reader}>
                {ids.map((id) => (
                  <Token
                    key={id}
                    id={`${name}-${id}`}
                    from={`audit-${id}`}
                    {...(id === ids.at(-1) && { state: 'active', word: 'head' })}
                  >
                    snapshot {id}
                  </Token>
                ))}
              </Place>
            ))}
          </Scene>
          <p className="viz__note">
            fast_forward(&apos;main&apos;, &apos;audit&apos;):{' '}
            <strong>{outcome ?? 'not run'}</strong>
          </p>
          <MiniSim<BranchState, BranchEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Load into audit', event: { type: 'load' } },
              { label: 'Another job writes to main', event: { type: 'other' } },
              { label: 'Fast-forward main', event: { type: 'publish' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
