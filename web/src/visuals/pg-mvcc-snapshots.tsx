import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { startAt } from './kit/sim'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  committedRows,
  currentLines,
  judge,
  LIMIT,
  mvcc,
  snapshotText,
  takeSnapshot,
  type Isolation,
  type MvccState,
  type Name,
  type Scenario,
  type Session,
  type Version,
} from './models/pg-mvcc-snapshots'
import {
  activity,
  FIXES,
  horizonOf,
  nextStatement,
  oldest,
  SNAPSHOT,
  verdict,
  XMAXES,
  XMINS,
  type Fix,
} from './models/pg-mvcc-views'

const NAMES: readonly Name[] = ['A', 'B']

const STATUS: Record<Session['status'], { state?: PartState; word: string }> = {
  idle: { word: 'no transaction' },
  open: { word: 'open' },
  waiting: { state: 'waiting', word: 'waits' },
  failed: { state: 'failed', word: 'error 40001' },
}

const ISO_NAME: Record<Isolation, string> = {
  'read-committed': 'Read Committed',
  'repeatable-read': 'Repeatable Read',
  serializable: 'Serializable',
}

function SessionPlace({ s, n, iso = false }: { s: MvccState; n: Name; iso?: boolean }) {
  const me = s.sessions[n]
  const read = s.scenario === 'featured' ? 'counted' : 'read qty'
  return (
    <Place
      name={`Session ${n}`}
      kind="process"
      stack
      empty={me.done ? 'its work is committed' : 'nothing yet'}
      {...STATUS[me.status]}
    >
      {iso && <Token id={`iso-${n}`}>{ISO_NAME[me.iso]}</Token>}
      {me.xid !== null && <Token id={`xid-${n}`}>is transaction {me.xid}</Token>}
      {me.snapshot && (
        <Token id={`snapshot-${n}`} rev={snapshotText(me.snapshot)}>
          snapshot {snapshotText(me.snapshot)}
        </Token>
      )}
      {me.read !== null && (
        <Token id={`read-${n}`} rev={me.reads}>
          {read} {me.read}
        </Token>
      )}
    </Place>
  )
}

const label = (s: MvccState, v: Version) =>
  s.scenario === 'featured' ? `v${v.id}: product ${v.product}` : `v${v.id}: qty ${v.qty}`

/** The versions on the page; with a viewer, each one says whether that session sees it. */
function Versions({ s, viewer }: { s: MvccState; viewer?: Name }) {
  const me = viewer && s.sessions[viewer]
  const snapshot = me?.snapshot
  return (
    <Place
      name={s.scenario === 'featured' ? 'Table featured' : 'Table inventory, product 7'}
      kind="store"
      stack
    >
      {s.versions.map((v) => {
        const seen = snapshot ? judge(v, snapshot, s.xacts, me.xid) : null
        return (
          <Token
            key={v.id}
            id={`v${v.id}`}
            rev={`${v.xmax} ${v.lockOnly} ${s.xacts[v.xmin]}`}
            {...(seen &&
              (seen.visible
                ? { state: 'active', word: `${viewer} sees it` }
                : { state: 'stale', word: `${viewer} skips it` }))}
          >
            <strong>{label(s, v)}</strong>
            <br />
            xmin {v.xmin}
            {v.xmax !== null && `, xmax ${v.xmax}${v.lockOnly ? ' (lock)' : ''}`}
            {seen && (
              <>
                <br />
                {seen.why}
              </>
            )}
          </Token>
        )
      })}
    </Place>
  )
}

function MvccScene({ s, still }: { s: MvccState; still: boolean }) {
  const has = s.sessions[s.viewer].snapshot !== null
  return (
    <Scene still={still}>
      <div className="boxes">
        {NAMES.map((n) => (
          <SessionPlace key={n} s={s} n={n} />
        ))}
      </div>
      <p className="viz__stage">
        {has ? `Row versions, judged by session ${s.viewer}’s snapshot` : 'Row versions'}
      </p>
      <Versions s={s} {...(has && { viewer: s.viewer })} />
    </Scene>
  )
}

function facts(s: MvccState): Fact[] {
  // A session that just ended has none left; then the other one's is worth a look.
  const other = s.viewer === 'A' ? 'B' : 'A'
  const n = !s.sessions[s.viewer].snapshot && s.sessions[other].snapshot ? other : s.viewer
  const snap = s.sessions[n].snapshot
  return [
    { name: 'Snapshot of session', value: n },
    { name: 'xmin: lowest running xid', value: snap ? String(snap.xmin) : 'no snapshot' },
    { name: 'xmax: highest finished + 1', value: snap ? String(snap.xmax) : 'no snapshot' },
    {
      name: 'Running list',
      value: snap ? snap.running.join(', ') || 'empty' : 'no snapshot',
    },
    ...Object.entries(s.xacts)
      .filter(([xid]) => Number(xid) > 800)
      .map(([xid, status]) => ({ name: `Status of T${xid}`, value: status })),
  ]
}

const SCENARIOS: readonly { value: Scenario; label: string }[] = [
  { value: 'sql', label: 'SQL computes qty - 1' },
  { value: 'app', label: 'App writes a number' },
  { value: 'featured', label: 'At most 2 featured' },
]

const LEVELS = (['read-committed', 'repeatable-read', 'serializable'] as const).map((value) => ({
  value,
  label: ISO_NAME[value],
}))

function Simulation({
  scenario,
  iso,
  still,
}: {
  scenario: Scenario
  iso: Isolation
  still: boolean
}) {
  const [machine] = useState(() => mvcc(scenario, iso))
  const sim = useSim(machine)
  const s = sim.state
  const rows = committedRows(s)
  const sold = NAMES.filter((n) => s.sessions[n].done).length
  const featured = scenario === 'featured'
  const wrong = featured ? rows.length > LIMIT : (rows[0]?.qty ?? 0) !== 10 - sold

  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Both sessions run this"
            lines={code(scenario, iso)}
            current={currentLines(sim.event)}
          />
          <Inspector
            label="What the snapshot holds"
            facts={facts(s)}
            before={sim.before && facts(sim.before)}
          />
          <div className="readouts">
            {featured ? (
              <Readout
                value={String(rows.length)}
                label={`featured products committed, ${LIMIT} allowed`}
                tone={wrong ? 'bad' : 'good'}
              />
            ) : (
              <>
                <Readout value={String(sold)} label="units sold" />
                <Readout
                  value={String(rows[0]?.qty)}
                  label="qty committed, started at 10"
                  tone={wrong ? 'bad' : 'good'}
                />
              </>
            )}
          </div>
          <p className="viz__note">
            A snapshot is printed as pg_current_snapshot() does: xmin:xmax:running list. Example
            xids.
          </p>
        </>
      }
    >
      <MvccScene s={s} still={still} />
      <SimPlayer sim={sim} />
      {s.question && (
        <Predict
          question={s.question.text}
          options={s.question.options}
          answer={s.question.answer}
          prediction={s.question.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.question.revealed}
          why={s.question.why}
        />
      )}
      {NAMES.map((by) => (
        <SimActions
          key={by}
          sim={sim}
          label={`Session ${by}`}
          actions={[
            { label: `${by}: SELECT`, event: { type: 'select', by } },
            { label: featured ? `${by}: INSERT` : `${by}: UPDATE`, event: { type: 'write', by } },
            { label: `${by}: COMMIT`, event: { type: 'commit', by } },
            { label: `${by}: ROLLBACK`, event: { type: 'rollback', by } },
          ]}
        />
      ))}
      <SimActions
        sim={sim}
        label="Somebody else"
        actions={[{ label: 'Commit elsewhere', event: { type: 'other', sells: false } }]}
      />
    </SimColumns>
  )
}

export default function PgMvccSnapshots() {
  const [scenario, setScenario] = useState<Scenario>('sql')
  const [iso, setIso] = useState<Isolation>('read-committed')
  return (
    <VisualFrame id="pg-mvcc-snapshots">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />
            <Choice label="Isolation level" options={LEVELS} value={iso} onChange={setIso} />
          </div>
          <Simulation
            key={`${scenario} ${iso}`}
            scenario={scenario}
            iso={iso}
            still={reducedMotion}
          />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const oneWriter = startAt(
  mvcc('sql', 'read-committed'),
  [],
  'One version, made long ago by transaction 700. Change the row, and compare the versions with what another session reads.',
)

export function PgRowVersions() {
  const sim = useSim(oneWriter)
  const s = sim.state
  const now = takeSnapshot(s)
  const seen = s.versions.find((v) => judge(v, now, s.xacts, null).visible)
  return (
    <VisualFrame id="pg-row-versions">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Versions s={s} />
            <Place name="Another session reads now" kind="process">
              <Token id="reader" rev={seen?.id ?? 0}>
                {seen
                  ? `qty ${seen.qty}, from v${seen.id}, without waiting`
                  : 'no row, without waiting'}
              </Token>
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Writer"
            actions={[
              { label: 'UPDATE', event: { type: 'write', by: 'A' } },
              { label: 'DELETE', event: { type: 'delete', by: 'A' } },
              { label: 'COMMIT', event: { type: 'commit', by: 'A' } },
              { label: 'ROLLBACK', event: { type: 'rollback', by: 'A' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const toOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }))

export function PgSnapshotJudge() {
  const [xmin, setXmin] = useState('790')
  const [xmax, setXmax] = useState('none')
  const v = verdict(xmin, xmax)
  return (
    <VisualFrame id="pg-snapshot-judge">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="The version’s xmin"
              options={toOptions(XMINS)}
              value={xmin}
              onChange={setXmin}
            />
            <Choice
              label="The version’s xmax"
              options={toOptions(XMAXES)}
              value={xmax}
              onChange={setXmax}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name={`Your snapshot ${snapshotText(SNAPSHOT)}`} stack>
              <Token id="below">below 801: all finished</Token>
              <Token id="list">801, 803: were running</Token>
              <Token id="between">802, 804: had finished</Token>
              <Token id="above">805 and up: had not finished</Token>
            </Place>
            <Place name="Row version" kind="store">
              <Token
                id="version"
                rev={`${xmin} ${xmax}`}
                {...(v.visible
                  ? { state: 'active', word: 'you see it' }
                  : { state: 'stale', word: 'you skip it' })}
              >
                qty 10, xmin {xmin}, xmax {xmax}
              </Token>
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {v.visible ? 'Visible' : 'Not visible'}: {v.why}.
          </p>
          <p className="viz__note">
            All these transactions have committed by now. Only what the snapshot recorded counts.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const bothRead = startAt(
  mvcc('sql', { A: 'read-committed', B: 'repeatable-read' }),
  [
    { type: 'select', by: 'A' },
    { type: 'select', by: 'B' },
  ],
  'Both sessions have read qty 10 inside an open transaction. Let someone sell a unit, then run both SELECTs again.',
)

export function PgIsolationLevels() {
  const sim = useSim(bothRead)
  const s = sim.state
  return (
    <VisualFrame id="pg-isolation-levels">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Versions s={s} />
            <div className="boxes">
              {NAMES.map((n) => (
                <SessionPlace key={n} s={s} n={n} iso />
              ))}
            </div>
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'Someone sells a unit', event: { type: 'other', sells: true } },
              { label: 'A: SELECT again', event: { type: 'select', by: 'A' } },
              { label: 'B: SELECT again', event: { type: 'select', by: 'B' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const inserted = (iso: Isolation) =>
  startAt(
    mvcc('featured', iso),
    [
      { type: 'select', by: 'A' },
      { type: 'select', by: 'B' },
      { type: 'write', by: 'A' },
      { type: 'write', by: 'B' },
    ],
    'The merchant had 1 featured product. Both sessions counted 1, and each inserted one more. Nobody has committed yet.',
  )
const SKEW = {
  'repeatable-read': inserted('repeatable-read'),
  serializable: inserted('serializable'),
} as const
type SkewLevel = keyof typeof SKEW

function WriteSkew({ iso, still }: { iso: SkewLevel; still: boolean }) {
  const sim = useSim(SKEW[iso])
  const s = sim.state
  const count = committedRows(s).length
  return (
    <>
      <Scene still={still}>
        <div className="boxes">
          {NAMES.map((n) => (
            <SessionPlace key={n} s={s} n={n} />
          ))}
        </div>
      </Scene>
      <MiniSim
        sim={sim}
        label="Do"
        actions={NAMES.map((by) => ({
          label: `${by}: COMMIT`,
          event: { type: 'commit' as const, by },
        }))}
      />
      <div className="readouts">
        <Readout
          value={String(count)}
          label={`featured products committed, ${LIMIT} allowed`}
          tone={count > LIMIT ? 'bad' : 'good'}
        />
      </div>
    </>
  )
}

export function PgWriteSkew() {
  const [iso, setIso] = useState<SkewLevel>('repeatable-read')
  return (
    <VisualFrame id="pg-write-skew">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Isolation level"
              options={LEVELS.filter(
                (l): l is { value: SkewLevel; label: string } => l.value in SKEW,
              )}
              value={iso}
              onChange={setIso}
            />
          </div>
          <WriteSkew key={iso} iso={iso} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const LOST_INTRO =
  'Stock is 10. Take turns: run the next statement of A or B, in the order you think is worst.'
const LOST = {
  app: startAt(mvcc('app', 'read-committed'), [], LOST_INTRO),
  atomic: startAt(mvcc('sql', 'read-committed'), [], LOST_INTRO),
  lock: startAt(mvcc('app', 'read-committed'), [], LOST_INTRO),
}
const FIX_OPTIONS = (Object.keys(FIXES) as Fix[]).map((value) => ({
  value,
  label: FIXES[value].label,
}))

function LostUpdate({ fix, still }: { fix: Fix; still: boolean }) {
  const sim = useSim(LOST[fix])
  const s = sim.state
  const sold = NAMES.filter((n) => s.sessions[n].done).length
  const qty = committedRows(s)[0]?.qty ?? 0
  return (
    <>
      <CodePanel label="Each session runs" lines={FIXES[fix].lines} />
      <Scene still={still}>
        <div className="boxes">
          {NAMES.map((n) => (
            <SessionPlace key={n} s={s} n={n} />
          ))}
        </div>
      </Scene>
      <MiniSim
        sim={sim}
        label="Next statement"
        actions={NAMES.map((n) => nextStatement(s, n, fix))}
      />
      <div className="readouts">
        <Readout value={String(sold)} label="units sold" />
        <Readout
          value={String(qty)}
          label="qty committed"
          tone={qty === 10 - sold ? 'good' : 'bad'}
        />
      </div>
    </>
  )
}

export function PgLostUpdate() {
  const [fix, setFix] = useState<Fix>('app')
  return (
    <VisualFrame id="pg-lost-update">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="How the sale is written"
              options={FIX_OPTIONS}
              value={fix}
              onChange={setFix}
            />
          </div>
          <LostUpdate key={fix} fix={fix} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const num = (n: number) => n.toLocaleString('en-US')

export function PgLongTransactions() {
  const sim = useSim(activity)
  const s = sim.state
  const first = oldest(s)
  return (
    <VisualFrame id="pg-long-transactions">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="pg_stat_activity" stack empty="no session holds a snapshot">
              {s.backends.map((b) => (
                <Token
                  key={b.pid}
                  id={String(b.pid)}
                  {...(b === first && { state: 'waiting', word: 'holds the horizon' })}
                >
                  pid {b.pid}: {b.state} since {b.start}
                  <br />
                  backend_xmin {num(b.xmin)}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'One hour passes', event: { type: 'hour' as const } },
              { label: 'End the oldest transaction', event: { type: 'end' as const } },
            ]}
          />
          <div className="readouts">
            <Readout
              value={num(s.nextXid - horizonOf(s))}
              label="transactions whose dead versions vacuum must keep"
              tone={s.nextXid - horizonOf(s) > 1_000_000 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">Example values: 400,000 transactions an hour.</p>
        </>
      )}
    </VisualFrame>
  )
}
