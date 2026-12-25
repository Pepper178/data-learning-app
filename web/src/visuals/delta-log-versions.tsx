import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { Inspector } from './kit/Inspector'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  liveFiles,
  MACHINE,
  number,
  statusOf,
  type Commit,
  type DeltaState,
  type Use,
} from './models/delta-log-versions'
import {
  clock,
  commitJson,
  COMMITS,
  commitName,
  liveAt,
  OBJECTS,
  REMOVED,
  TIMES,
  UPDATE,
  versionAt,
  type ObjectId,
} from './models/delta-log-views'
import { PredictOnce } from './predict-once'

const USE: Record<Use, { state: PartState; word: string }> = {
  live: { state: 'idle', word: 'in the latest version' },
  old: { state: 'stale', word: 'old versions only' },
  uncommitted: { state: 'waiting', word: 'in no commit' },
}

const signed = (c: Commit) =>
  [...c.removes.map((f) => `−${f.name}`), ...c.adds.map((f) => `+${f.name}`)].join(' ')

function DeltaScene({
  s,
  before,
  still,
}: {
  s: DeltaState
  before: DeltaState | null
  still: boolean
}) {
  const { read } = s
  const added = (name: string) => before && !before.storage.some((f) => f.name === name)
  return (
    <Scene still={still}>
      <Place name="_delta_log" kind="store" stack word={`day ${s.day}`} empty="no commit yet">
        {s.checkpoint !== null && (
          <Token
            id="checkpoint"
            rev={s.checkpoint}
            {...(read?.checkpoint === s.checkpoint && { state: 'active', word: 'read' })}
          >
            <strong>0000{s.checkpoint}.checkpoint.parquet</strong>
            <br />
            live files:{' '}
            {liveFiles(s.log, s.checkpoint)
              .map((f) => f.name)
              .join(' ')}
          </Token>
        )}
        {s.log.map((c, v) => (
          <Token
            key={v}
            id={`commit-${v}`}
            {...(read?.replayed.includes(v)
              ? { state: 'active', word: 'read' }
              : before && v >= before.log.length && { state: 'new' })}
          >
            <strong>0000{v}.json</strong> {c.op}
            <br />
            {signed(c)}
          </Token>
        ))}
      </Place>
      <Place name="Data files on storage" kind="store" stack>
        {s.storage.map((f) => (
          <Token
            key={f.name}
            id={f.name}
            {...(added(f.name) ? { state: 'new' } : USE[statusOf(s, f)])}
          >
            <strong>{f.name}</strong> orders {f.from} to {f.to}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function DeltaLogVersions() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const { lines, current } = code(sim.event, s)
  const { read } = s
  return (
    <VisualFrame id="delta-log-versions">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="SQL on orders" lines={lines} current={current} />
              <Inspector
                label="Live files per version"
                facts={s.log.map((_, v) => ({
                  name: `version ${v}`,
                  value: liveFiles(s.log, v)
                    .map((f) => f.name)
                    .join(' '),
                }))}
              />
              <div className="readouts">
                <Readout
                  value={read ? (read.rows === null ? 'fails' : number(read.rows)) : '…'}
                  label={read?.restore ? 'orders after RESTORE' : 'orders the read returns'}
                  tone={read ? (read.rows === null ? 'bad' : 'good') : 'neutral'}
                />
                <Readout value={String(s.storage.length)} label="data files on storage" />
              </div>
              <p className="viz__note">
                Example: 1,000 orders in a full file, a table without deletion vectors, short file
                names. Databricks decides when to write a checkpoint; here you decide. The entries
                that VACUUM adds to the history are not shown.
              </p>
            </>
          }
        >
          <DeltaScene s={s} before={sim.before?.s ?? null} still={reducedMotion} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Read or go back"
            actions={[
              { label: 'Read latest', event: { type: 'read', version: 'latest' } },
              { label: 'VERSION AS OF 1', event: { type: 'read', version: 1 } },
              { label: 'RESTORE to 1', event: { type: 'restore' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Maintain it"
            actions={[
              { label: 'Write a checkpoint', event: { type: 'checkpoint' } },
              { label: 'VACUUM 8 days later', event: { type: 'vacuum' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it"
            actions={[{ label: 'Writer dies before its commit', event: { type: 'crash' } }]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: open a commit and see which files are live in that version. */
export function CommitFiles() {
  const [version, setVersion] = useState(1)
  const live = liveAt(version)
  const names = [...new Set(COMMITS.flatMap((c) => c.adds))]
  return (
    <VisualFrame id="delta-commit-files">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Open a commit of orders"
            options={COMMITS.map((_, v) => ({ value: String(v), label: `version ${v}` }))}
            value={String(version)}
            onChange={(v) => setVersion(Number(v))}
          />
          <CodePanel label={commitName(version)} lines={commitJson(version)} />
          <Scene still={reducedMotion}>
            <Place name={`Files of orders, version ${version}`} kind="store">
              {names.map((f) => (
                <Token
                  key={f}
                  id={f}
                  {...(live.includes(f)
                    ? { state: 'active', word: 'live' }
                    : COMMITS.findIndex((c) => c.adds.includes(f)) > version
                      ? { state: 'waiting', word: 'not written yet' }
                      : { state: 'stale', word: 'removed' })}
                >
                  {f}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            {version === 2
              ? 'Version 2 joins two small files into one. It adds no orders: two remove lines, one add line.'
              : `Version ${version} is every add up to here, minus every remove: ${live.length} live files.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: what one changed row writes, with and without deletion vectors. */
export function UpdateFiles() {
  const [vectors, setVectors] = useState<'off' | 'on'>('off')
  const { files, written, note } = UPDATE[vectors]
  const LOOK = {
    old: { state: 'stale', word: 'removed from the table' },
    live: { state: 'idle', word: '' },
    new: { state: 'new', word: 'new' },
  } as const
  return (
    <VisualFrame id="delta-update-files">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Deletion vectors"
            options={[
              { value: 'off', label: 'off' },
              { value: 'on', label: 'on' },
            ]}
            value={vectors}
            onChange={setVectors}
          />
          <CodePanel
            label="One order changes"
            lines={['UPDATE main.sales.orders', "SET country = 'VN'", 'WHERE order_id = 6412;']}
          />
          <Scene still={reducedMotion}>
            <Place name="What the commit leaves on storage" kind="store" stack>
              {files.map((f) => (
                <Token key={f.name} id={f.name} {...LOOK[f.use]}>
                  <strong>{f.name}</strong>: {f.text}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            {note} Rows written: {number(written)}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a timestamp picks the newest version committed by then. */
export function TimestampVersion() {
  const first = TIMES[0]
  const last = TIMES[TIMES.length - 1] ?? first
  const [minutes, setMinutes] = useState(600)
  const version = versionAt(minutes)
  return (
    <VisualFrame id="delta-timestamp-version">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="TIMESTAMP AS OF '2026-12-17 …'"
            min={first}
            max={last}
            step={5}
            value={minutes}
            onChange={setMinutes}
            format={clock}
          />
          <Scene still={reducedMotion}>
            <Place name="Commits of orders on 17 December" kind="store" stack>
              {TIMES.map((t, v) => (
                <Token
                  key={t}
                  id={`v${v}`}
                  {...(v === version
                    ? { state: 'active', word: 'this one is read' }
                    : v > version
                      ? { state: 'stale', word: 'later' }
                      : {})}
                >
                  version {v}, committed at {clock(t)}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            {clock(minutes)} falls {minutes === TIMES[version] ? 'exactly on' : 'after'} the commit
            of version {version}, so you read version {version}. There is no version for every
            minute, only one per commit.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the retention decides which removed files VACUUM deletes. */
export function VacuumWindow() {
  const [days, setDays] = useState(7)
  const kept = REMOVED.filter((f) => f.days <= days)
  return (
    <VisualFrame id="delta-vacuum-window">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="delta.deletedFileRetentionDuration"
            min={7}
            max={30}
            value={days}
            onChange={setDays}
            format={(d) => `${d} days`}
          />
          <Scene still={reducedMotion}>
            <Place name="orders on storage when VACUUM runs" kind="store" stack>
              <Token id="part-0014">part-0014, in the latest version</Token>
              {REMOVED.map((f) => (
                <Token
                  key={f.name}
                  id={f.name}
                  {...(f.days <= days
                    ? { state: 'stale', word: 'kept' }
                    : { state: 'failed', word: 'deleted' })}
                >
                  {f.name}, left the table {f.days} days ago
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            VACUUM keeps {kept.length} of the {REMOVED.length} old files. You can go back at most{' '}
            {days} days, and you pay to store what you keep.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

const OBJECT_IDS = Object.keys(OBJECTS) as ObjectId[]

/** Learn step 5: walk down the names of Unity Catalog to one object and its files. */
export function CatalogLevels() {
  const [id, setId] = useState<ObjectId>('orders')
  const o = OBJECTS[id]
  const level = (depth: number) => [...new Set(OBJECT_IDS.map((x) => OBJECTS[x].path[depth] ?? ''))]
  return (
    <VisualFrame id="uc-three-levels">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Object"
            options={OBJECT_IDS.map((value) => ({ value, label: OBJECTS[value].label }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            {['Catalogs in the metastore', 'Schemas in main', `Objects in main.${o.path[1]}`].map(
              (name, depth) => (
                <Place key={depth} name={name}>
                  {level(depth)
                    .filter(
                      (n) =>
                        depth < 2 ||
                        OBJECT_IDS.some(
                          (x) => OBJECTS[x].path[2] === n && OBJECTS[x].path[1] === o.path[1],
                        ),
                    )
                    .map((n) => (
                      <Token
                        key={n}
                        id={`${depth}-${n}`}
                        {...(o.path[depth] === n && { state: 'active', word: 'chosen' })}
                      >
                        {n}
                      </Token>
                    ))}
                </Place>
              ),
            )}
          </Scene>
          <Rows
            head={['This object', o.label]}
            rows={[
              ['kind', o.kind],
              ['its files', o.files],
              ['when dropped', o.drop],
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
