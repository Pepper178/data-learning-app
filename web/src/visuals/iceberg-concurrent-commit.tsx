import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  blockers,
  byId,
  byName,
  CATALOGS,
  OLD_FILE,
  READERS,
  rowsOf,
  SCHEMA,
  TWO_COMMITS,
  VERSIONS,
  type CatalogEvent,
  type CatalogState,
  type Reader,
  type SchemaEvent,
  type SchemaState,
} from './models/iceberg-catalog-views'
import {
  actionOf,
  JOBS,
  raceOf,
  request,
  WRITERS,
  type JobId,
  type Phase,
  type RaceEvent,
  type RaceState,
  type Writer,
} from './models/iceberg-concurrent-commit'
import { PredictOnce } from './predict-once'

const JOB_OPTIONS = (Object.keys(JOBS) as JobId[]).map((value) => ({ value, label: JOBS[value] }))

const PHASE: Record<Phase, { state: PartState; word: string }> = {
  ready: { state: 'idle', word: 'not started' },
  written: { state: 'waiting', word: 'files written' },
  checked: { state: 'waiting', word: 'ready to commit' },
  refused: { state: 'waiting', word: 'refused, may retry' },
  failed: { state: 'failed', word: 'failed' },
  committed: { state: 'idle', word: 'committed' },
}

function WriterPlace({ s, name }: { s: RaceState; name: Writer }) {
  const w = s.writers[name]
  return (
    <Place name={`Job ${name}`} kind="process" stack {...PHASE[w.phase]}>
      <Token id={`job-${name}`}>{JOBS[w.job]}</Token>
      {w.phase !== 'ready' && w.phase !== 'committed' && (
        <Token id={`plan-${name}`} rev={w.start}>
          read snapshot {w.start}
          {w.removes.length > 0 && (
            <>
              <br />
              replaces {w.removes.join(', ')}
            </>
          )}
          <br />
          adds {w.adds.map((f) => f.name).join(', ')}
        </Token>
      )}
      {w.problem && (
        <Token id={`problem-${name}`} state="failed" word="">
          ValidationException: {w.problem}
        </Token>
      )}
    </Place>
  )
}

function CatalogPlace({ s }: { s: RaceState }) {
  const { answer } = s
  return (
    <Place name="REST catalog" kind="process" stack>
      <Token id="main" rev={s.current} {...(answer?.ok && { from: `plan-${answer.to}` })}>
        orders, main → <strong>snapshot {s.current}</strong>
      </Token>
      {answer && (
        <Token
          id="answer"
          rev={`${answer.to}${answer.expected}${answer.found}`}
          from={`job-${answer.to}`}
          {...(answer.ok
            ? { state: 'new', word: '200, moved' }
            : { state: 'failed', word: '409, refused' })}
        >
          {answer.to} asks: still at {answer.expected}? It was at {answer.found}.
        </Token>
      )}
    </Place>
  )
}

function RaceScene({ s, still }: { s: RaceState; still: boolean }) {
  const last = s.answer?.ok ? s.log.at(-1) : undefined
  return (
    <Scene still={still}>
      <div className="boxes boxes--3">
        {WRITERS.map((name) => (
          <WriterPlace key={name} s={s} name={name} />
        ))}
      </div>
      <CatalogPlace s={s} />
      <Place name="Data files of the current snapshot" kind="store">
        {s.files.map((f) => {
          const added = last?.added.includes(f)
          return (
            <Token
              key={f.name}
              id={f.name}
              {...(added && last && { state: 'new', from: `plan-${last.by}` })}
            >
              {f.name}, {f.day} Dec
            </Token>
          )
        })}
      </Place>
    </Scene>
  )
}

function facts(s: RaceState): Fact[] {
  return [
    { name: 'main', value: `snapshot ${s.current}` },
    ...WRITERS.map((name) => ({
      name: `${name} is built on`,
      value: s.writers[name].base === null ? 'nothing yet' : `snapshot ${s.writers[name].base}`,
    })),
    ...WRITERS.map((name) => ({
      name: `${name}, commit requests`,
      value: String(s.writers[name].requests),
    })),
  ]
}

const advance = (s: RaceState) =>
  WRITERS.map((name) => ({
    label: `${name}: ${actionOf(s.writers[name])}`,
    event: { type: 'advance' as const, writer: name },
  }))

function Simulation({ a, b, still }: { a: JobId; b: JobId; still: boolean }) {
  const [race] = useState(() => raceOf(a, b))
  const sim = useSim(race)
  const { s } = sim.state
  // An answered question is an event too, but not one of a job.
  const last = sim.history.findLast(({ event }) => 'writer' in event)?.event
  const acting = last && 'writer' in last ? last.writer : 'A'
  const { lines, current } = request(s, acting)
  return (
    <SimColumns
      side={
        <>
          <CodePanel label={`Commit request of job ${acting}`} lines={lines} current={current} />
          <Inspector
            label="Commit internals"
            facts={facts(s)}
            before={sim.before && facts(sim.before.s)}
          />
          <p className="viz__note">
            Shortened. A refused commit is retried up to 4 times by default. A failed check is not
            retried. Any engine can run a job, as long as it uses this catalog. Deletes are drawn
            the way Spark does them by default: copy-on-write, isolation level serializable.
          </p>
        </>
      }
    >
      <RaceScene s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      {advance(s).map(({ label, event }) => (
        <SimActions
          key={event.writer}
          sim={sim}
          label={`Job ${event.writer}`}
          actions={[{ label, event }]}
        />
      ))}
    </SimColumns>
  )
}

export default function IcebergConcurrentCommit() {
  const [a, setA] = useState<JobId>('compact')
  const [b, setB] = useState<JobId>('delete')
  return (
    <VisualFrame id="iceberg-concurrent-commit">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Job A" options={JOB_OPTIONS} value={a} onChange={setA} />
            <Choice label="Job B" options={JOB_OPTIONS} value={b} onChange={setB} />
          </div>
          <Simulation key={`${a} ${b}`} a={a} b={b} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: two engines commit through two catalogs, and the table splits in two. */
export function TwoCatalogs() {
  const sim = useSim(CATALOGS)
  const { hive, rest, flink } = sim.state
  const written = rowsOf({ ...rest, flink: hive.flink + rest.flink })
  const catalogs = [
    { id: 'hive', name: 'Hive Metastore', pointer: hive, used: flink === 'hive' },
    { id: 'rest', name: 'REST catalog', pointer: rest, used: true },
  ]
  return (
    <VisualFrame id="iceberg-two-catalogs">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Flink" kind="process">
                <Token id="flink" rev={flink}>
                  commits through {flink === 'hive' ? 'Hive Metastore' : 'REST'}
                </Token>
              </Place>
              <Place name="Spark" kind="process">
                <Token id="spark">commits through REST</Token>
              </Place>
            </div>
            <div className="boxes">
              {catalogs.map(({ id, name, pointer, used }) => (
                <Place
                  key={id}
                  name={name}
                  kind="store"
                  stack
                  {...(!used && { state: 'stale' as const, word: 'not used' })}
                >
                  <Token
                    id={id}
                    rev={pointer.snapshot}
                    from={
                      id === 'hive' || (flink === 'rest' && pointer.flink > 0) ? 'flink' : 'spark'
                    }
                  >
                    payments → snapshot {pointer.snapshot}
                  </Token>
                  <Token id={`${id}-rows`}>{rowsOf(pointer).toLocaleString('en-US')} rows</Token>
                </Place>
              ))}
            </div>
          </Scene>
          <p className="viz__note">
            With the loads of both engines, the table should have{' '}
            <strong>{written.toLocaleString('en-US')} rows</strong>.
          </p>
          <MiniSim<CatalogState, CatalogEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Flink adds 100 rows', event: { type: 'flink' } },
              { label: 'Spark adds 100 rows', event: { type: 'spark' } },
              { label: 'Move Flink to REST', event: { type: 'move' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a compaction and a delete on different files, when both want to commit. */
export function TwoCommits() {
  const sim = useSim(TWO_COMMITS)
  const { s } = sim.state
  return (
    <VisualFrame id="iceberg-two-appends">
      {({ reducedMotion }) => (
        <>
          <RaceScene s={s} still={reducedMotion} />
          <MiniSim<typeof sim.state, RaceEvent | { type: 'predict'; value: string | null }>
            sim={sim}
            label="Act"
            actions={advance(s)}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: choose who reads the table, and see which format versions are left. */
export function FormatVersions() {
  const [used, setUsed] = useState<readonly Reader[]>(READERS.map((r) => r.name))
  const newest = VERSIONS.filter((v) => blockers(v.version, used).length === 0).at(-1)
  return (
    <VisualFrame id="iceberg-format-versions">
      {({ reducedMotion }) => (
        <>
          <div className="controls" role="group" aria-label="Who reads the shipments table">
            <span className="ctl__label">Who reads the shipments table?</span>
            {READERS.map(({ name, reads }) => (
              <Toggle
                key={name}
                label={`${name}, up to v${reads}`}
                pressed={used.includes(name)}
                onChange={(on) => setUsed(on ? [...used, name] : used.filter((n) => n !== name))}
              />
            ))}
          </div>
          <Scene still={reducedMotion}>
            <Place name="Format versions for shipments" stack>
              {VERSIONS.map(({ version, brings }) => {
                const by = blockers(version, used)
                return (
                  <Token
                    key={version}
                    id={`v${version}`}
                    {...(by.length > 0
                      ? { state: 'failed', word: `not for ${by.join(', ')}` }
                      : { word: 'possible' })}
                  >
                    v{version}: {brings}
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {used.length === 0
              ? 'Nobody reads the table, so nothing limits the version.'
              : `With these readers, shipments can go up to v${newest?.version}. An upgrade cannot be undone, so check the list first.`}{' '}
            Example versions: look up what your own engines support.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the same old file read by column id and by column name. */
export function ColumnIds() {
  const sim = useSim(SCHEMA)
  const { columns } = sim.state
  const has = (name: string) => columns.some((c) => c.name === name)
  return (
    <VisualFrame id="iceberg-column-ids">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Old data file, never rewritten" kind="store">
              {OLD_FILE.map((f) => (
                <Token key={f.id} id={`file-${f.id}`}>
                  id {f.id}, {f.name}: {f.value}
                </Token>
              ))}
            </Place>
          </Scene>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Column now</th>
                  <th scope="col">By id: Iceberg</th>
                  <th scope="col">By name</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name} (id {c.id})
                    </td>
                    <td>{byId(c)}</td>
                    <td>
                      {byName(c)}
                      {byName(c) !== byId(c) && <strong> ✕ wrong</strong>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <MiniSim<SchemaState, SchemaEvent>
            sim={sim}
            label="ALTER TABLE customers"
            actions={[
              { label: 'Swap the two names', event: { type: 'swap' } },
              has('segment')
                ? { label: 'Drop segment', event: { type: 'drop' } }
                : { label: 'Add segment', event: { type: 'add' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
