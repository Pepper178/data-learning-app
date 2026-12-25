import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  allFiles,
  code,
  found,
  judge,
  layOut,
  MACHINE,
  manifestMayMatch,
  matches,
  range,
  toOpen,
  type DataFile,
  type Manifest,
  type PruneState,
  type QueryId,
  type Verdict,
} from './models/iceberg-pruning'
import {
  DAY_GB,
  DAYS,
  EVOLVE,
  project,
  TRANSFORMS,
  type EvolveEvent,
  type EvolveState,
  type TransformId,
} from './models/iceberg-partition-views'
import { PredictOnce } from './predict-once'

const QUERIES: readonly { value: QueryId; label: string }[] = [
  { value: 'day-user', label: '5 Dec, user 42' },
  { value: 'hour', label: 'One hour of 5 Dec' },
  { value: 'user', label: 'User 42, any day' },
  { value: 'cast', label: '5 Dec, with a CAST' },
]

const SKIPPED: Record<Exclude<Verdict, 'open'>, string> = {
  partition: 'skipped by partition',
  time: 'skipped by event_time',
  user: 'skipped by user_id',
}

function look(s: PruneState, m: Manifest, f: DataFile): { state?: PartState; word?: string } {
  if (s.stage === 0) return {}
  if (!manifestMayMatch(m, s.query)) return { state: 'stale', word: 'never looked at' }
  if (s.stage === 1) return {}
  const verdict = judge(m, f, s.query)
  if (verdict !== 'open') return { state: 'stale', word: SKIPPED[verdict] }
  if (s.stage === 2) return { state: 'waiting', word: 'may match' }
  const n = matches(m, f, s.query)
  return n > 0
    ? { state: 'active', word: `opened, ${n} match${n === 1 ? '' : 'es'}` }
    : { state: 'failed', word: 'opened, no match' }
}

const span = ([min, max]: [number, number], format: (n: number) => string = String) =>
  min === max ? format(min) : `${format(min)} to ${format(max)}`
const oclock = (h: number) => `${String(h).padStart(2, '0')}h`

function ManifestPlace({ s, m }: { s: PruneState; m: Manifest }) {
  const read = manifestMayMatch(m, s.query)
  return (
    <Place
      name={m.name}
      kind="store"
      stack
      {...(s.stage > 0 && (read ? { word: 'read' } : { state: 'stale' as const, word: 'skipped' }))}
    >
      <p className="box__empty">
        {m.day} Dec, a partition per {m.spec === 'days' ? 'day' : 'hour'}
      </p>
      {m.files.map((f) => (
        <Token key={f.name} id={f.name} {...look(s, m, f)}>
          <strong>{f.name}</strong>
          {f.hour !== null && `, partition ${oclock(f.hour)}`}
          <br />
          {f.hour === null && (
            <>
              event_time {span(range(f.rows.map((r) => r.hour)), oclock)}
              <br />
            </>
          )}
          user_id {span(range(f.rows.map((r) => r.user)))}
        </Token>
      ))}
    </Place>
  )
}

export default function IcebergPruning() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const { lines, current } = code(s, sim.event)
  return (
    <VisualFrame id="iceberg-pruning">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Query"
            options={QUERIES}
            value={s.query}
            onChange={(query) => sim.send({ type: 'ask', query })}
          />
          <SimColumns
            side={
              <>
                <CodePanel label="Spark SQL (shortened)" lines={lines} current={current} />
                <div className="readouts">
                  <Readout
                    value={s.stage < 2 ? '?' : `${toOpen(s).length} of ${allFiles(s)}`}
                    label="files opened"
                  />
                  <Readout value={s.stage < 3 ? '?' : String(found(s))} label="rows returned" />
                </div>
                <p className="viz__note">
                  Example data: 12 events a day, 4 in a full file. The manifests hold the ranges you
                  see; the rows are only in the data files. By default, rewrite_data_files skips a
                  group with fewer than 5 small files (min-input-files). The groups here are smaller
                  only to fit the picture.
                </p>
              </>
            }
          >
            <Scene still={reducedMotion}>
              <p className="viz__stage">Manifests and the data files they list</p>
              <div className="boxes boxes--3">
                {s.manifests.map((m) => (
                  <ManifestPlace key={m.name} s={s} m={m} />
                ))}
              </div>
            </Scene>
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Change the settings"
              actions={[
                { label: 'Order by user_id', event: { type: 'sort' } },
                { label: 'Partition by hours', event: { type: 'hours' } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Write data"
              actions={[
                { label: 'Rewrite 5 Dec', event: { type: 'rewrite' } },
                { label: 'Write 6 Dec', event: { type: 'write' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

const TRANSFORM_IDS = ['days', 'hours', 'bucket', 'truncate'] as const

/** Learn step 1: the partition value is computed from the row. */
export function PartitionTransforms() {
  const [id, setId] = useState<TransformId>('days')
  const t = TRANSFORMS[id]
  return (
    <VisualFrame id="iceberg-partition-transforms">
      {() => (
        <>
          <Choice
            label="PARTITIONED BY"
            options={TRANSFORM_IDS.map((value) => ({ value, label: TRANSFORMS[value].label }))}
            value={id}
            onChange={setId}
          />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t.column}, in the row</th>
                  <th scope="col">partition, computed</th>
                </tr>
              </thead>
              <tbody>
                {t.rows.map(([value, partition]) => (
                  <tr key={value}>
                    <td>{value}</td>
                    <td>{partition}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="viz__note" aria-live="polite">
            {t.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: Iceberg turns a filter on event_time into one on the partition. */
export function HiddenFilter() {
  const [hours, setHours] = useState(48)
  const { from, day, partial } = project(hours)
  return (
    <VisualFrame id="iceberg-hidden-filter">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="WHERE event_time >="
            min={0}
            max={90}
            step={6}
            value={hours}
            onChange={setHours}
            format={(h) => project(h).from}
          />
          <Scene still={reducedMotion}>
            <Place name="Partitions by days(event_time)" kind="store">
              {DAYS.map((d) => (
                <Token
                  key={d}
                  id={`day-${d}`}
                  {...(d < day
                    ? { state: 'stale', word: 'skipped' }
                    : {
                        state: 'active',
                        word: d === day && partial ? 'read, then filtered' : 'read',
                      })}
                >
                  2026-12-0{d}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            You filter on event_time from {from}. Iceberg derives: partition day from 2026-12-0{day}
            .
            {partial &&
              ` ${day} Dec is read as a whole, and its rows before the filter are dropped afterwards.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a new spec is for new files; old files keep theirs. */
export function SpecEvolution() {
  const sim = useSim(EVOLVE)
  const { spec, days } = sim.state
  return (
    <VisualFrame id="iceberg-spec-evolution">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="metadata.json" kind="store" stack>
              <Token id="spec-0">
                spec 0: days(event_time){spec === 'days' && ', used for new files'}
              </Token>
              {spec === 'hours' && (
                <Token id="spec-1" state="new">
                  spec 1: hours(event_time), used for new files
                </Token>
              )}
            </Place>
            <Place name="What one hour of each day costs to read" kind="store" stack>
              {days.map((d) => (
                <Token
                  key={d.day}
                  id={`day-${d.day}`}
                  word={d.spec === 'days' ? `${DAY_GB} GB` : `${(DAY_GB / 24).toFixed(1)} GB`}
                >
                  {d.day} Dec, {d.spec === 'days' ? 'spec 0: 1 partition' : 'spec 1: 24 partitions'}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<EvolveState, EvolveEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'REPLACE days WITH hours', event: { type: 'alter' } },
              { label: 'Write the next day', event: { type: 'write' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the same 12 rows, in arrival order and sorted. */
export function SortedRanges() {
  const [sorted, setSorted] = useState(false)
  const [user, setUser] = useState(42)
  const { files } = layOut(5, 'days', sorted)
  const ranges = files.map((f) => ({
    name: f.name,
    users: range(f.rows.map((r) => r.user)),
    rows: f.rows,
  }))
  const read = ranges.filter(({ users: [min, max] }) => user >= min && user <= max).length
  return (
    <VisualFrame id="iceberg-sorted-ranges">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider label="WHERE user_id =" min={1} max={99} value={user} onChange={setUser} />
            <Toggle label="WRITE ORDERED BY user_id" pressed={sorted} onChange={setSorted} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="One day of clickstream" kind="store" stack>
              {ranges.map(({ name, users: [min, max], rows }) => (
                <Token
                  key={name}
                  id={name}
                  {...(user < min || user > max
                    ? { state: 'stale', word: 'skipped' }
                    : { state: 'active', word: 'must be opened' })}
                >
                  <strong>
                    {name}: min {min}, max {max}
                  </strong>
                  <br />
                  users {rows.map((r) => r.user).join(', ')}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {sorted ? 'Sorted' : 'In arrival order'}: {read} of {ranges.length} files may hold user{' '}
            {user}.{' '}
            {sorted ? 'Each file has its own narrow range.' : 'Every file spans almost every user.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
