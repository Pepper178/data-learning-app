import { useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  BATCH,
  CAUSES,
  COPIES,
  DUMP_CHECKS,
  DUMP_EVERY,
  LOSSES,
  outage,
  RETRY,
  TIMEOUT_S,
  type Cause,
  type DumpCheck,
  type Loss,
  type RetryEvent,
  type RetryState,
} from './models/ds-failure-views'
import {
  archivedTo,
  AXIS,
  clock,
  code,
  currentLines,
  downtime,
  exposure,
  lost,
  machine,
  restoreCode,
  span,
  type RecoveryState,
  type Setup,
} from './models/ds-rpo-timeline'
import { PredictOnce } from './predict-once'

const TICKS = ['Mon 00', 'Mon 12', 'Tue 00', 'Tue 12']
const col = (min: number) => (min / AXIS) * TICKS.length
const WORK_TICKS = ['0', '30', '60', '90', '120', '150']
const workCol = (min: number) => min / 30

/** The two days: what ran, what was copied, and what came back. */
function TwoDays({ setup, s }: { setup: Setup; s: RecoveryState }) {
  const { failed, recovered, stuck, now } = s
  const tableLost = failed?.kind === 'drop' && recovered?.point === null
  const end = failed?.at ?? now
  const wal = setup.protection !== 'dump'
  const vmGone = failed?.kind === 'vm'
  const gone = vmGone && !setup.offsite
  const first = s.backups[0]?.at ?? 0
  const down = failed && Math.min(AXIS, failed.at + Math.max(downtime(s), 10))
  const point = recovered?.point ?? null
  const columns = TICKS.length
  return (
    <Timeline
      label="Two days of the platform’s Postgres"
      ticks={TICKS}
      now={col(end)}
      nowLabel={failed ? `the failure, ${clock(failed.at)}` : `now, ${clock(now)}`}
    >
      <TimelineRow
        columns={columns}
        name="Database"
        word={
          !failed
            ? 'running'
            : tableLost
              ? 'back, without merchants'
              : recovered && point !== null
                ? 'back in service'
                : '✕ down'
        }
        spans={[
          { from: 0, to: col(end) },
          ...(failed && down ? [{ from: col(end), to: col(down), state: 'failed' as const }] : []),
        ]}
      />
      <TimelineRow
        columns={columns}
        name={wal ? 'Base backups' : 'Dumps'}
        word={gone ? '✕ gone with the VM' : setup.offsite ? 'off-site' : 'in Silo, same VM'}
        spans={[]}
        marks={s.backups.map((b) => col(b.at))}
      >
        {s.backups
          .map(
            (b) =>
              `${clock(b.at)}: ${b.ok ? (b.tested ? 'tested, restores' : 'job says success') : '✕ cut short, job says success'}`,
          )
          .join(' · ')}
      </TimelineRow>
      {wal && (
        <TimelineRow
          columns={columns}
          name="WAL archive"
          word={gone ? '✕ gone with the VM' : stuck === null ? 'up to date' : '✕ refuses new WAL'}
          spans={[
            { from: col(first), to: col(archivedTo(s)), state: gone ? 'stale' : 'active' },
            ...(stuck !== null && end > stuck
              ? [
                  {
                    from: col(stuck),
                    to: col(end),
                    state:
                      failed && failed.kind !== 'drop' ? ('failed' as const) : ('waiting' as const),
                  },
                ]
              : []),
          ]}
        >
          {stuck === null
            ? 'Every change since the first base backup'
            : `Archived up to ${clock(stuck)}; the rest is on the server’s own disk`}
        </TimelineRow>
      )}
      {setup.protection === 'replica' && (
        <TimelineRow
          columns={columns}
          name="Synchronous replica"
          word={
            vmGone
              ? '✕ gone with the VM'
              : failed?.kind === 'drop'
                ? '✕ dropped the table too'
                : failed && recovered
                  ? 'promoted'
                  : 'has every commit'
          }
          spans={[{ from: 0, to: col(end), state: vmGone ? 'stale' : 'idle' }]}
        />
      )}
      {failed && recovered && (
        <TimelineRow
          columns={columns}
          name="Data you get back"
          word={tableLost ? '✕ no table' : point === null ? '✕ nothing' : `as of ${clock(point)}`}
          spans={[
            ...(point === null ? [] : [{ from: 0, to: col(point), state: 'new' as const }]),
            { from: col(point ?? 0), to: col(failed.at), state: 'failed' },
          ]}
        >
          {lost(s) === 'nothing'
            ? 'No write is missing'
            : `Lost: ${lost(s)}${point === null ? '' : `, from ${clock(point)} to ${clock(failed.at)}`}`}
        </TimelineRow>
      )}
    </Timeline>
  )
}

/** The minutes after the failure: what the downtime is made of. */
function RecoveryWork({ s }: { s: RecoveryState }) {
  const rows = s.work.map((w, i) => ({
    ...w,
    from: s.work.slice(0, i).reduce((sum, x) => sum + x.min, 0),
  }))
  return (
    <Timeline label="Minutes since the failure" ticks={WORK_TICKS}>
      {rows.map((w) => (
        <TimelineRow
          key={w.what}
          columns={WORK_TICKS.length}
          name={w.what}
          word={`${w.ok ? '' : '✕ '}${span(w.min)}`}
          spans={[
            {
              from: workCol(w.from),
              to: workCol(w.from + w.min),
              state: w.ok ? 'active' : 'failed',
            },
          ]}
        />
      ))}
    </Timeline>
  )
}

function facts(setup: Setup, s: RecoveryState): Fact[] {
  const last = s.backups.at(-1)
  return [
    { name: 'Newest backup', value: last ? clock(last.at) : 'none' },
    {
      name: 'WAL archived up to',
      value: setup.protection === 'dump' ? 'no archive' : clock(archivedTo(s)),
    },
    { name: 'Lost if the disk dies soon', value: s.failed ? 'it is too late' : exposure(setup, s) },
  ]
}

function Outage({ setup }: { setup: Setup }) {
  const [m] = useState(() => machine(setup))
  const sim = useSim(m)
  const { s } = sim.state
  const restored = restoreCode(setup, s)
  const loss = lost(s)
  const event = sim.event
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="How platform-pg is protected, shortened"
            lines={code(setup)}
            current={currentLines(setup, event)}
          />
          {restored.length > 0 && <CodePanel label="What brought it back" lines={restored} />}
          <Inspector
            label="What you can count on"
            facts={facts(setup, s)}
            before={sim.before && facts(setup, sim.before.s)}
          />
          <p className="viz__note">
            Example durations: 40 min to load a dump, 15 min to copy a base backup, 1 min to replay
            an hour of WAL, 60 min to build a VM. The replica runs on the same VM.
          </p>
        </>
      }
    >
      <div className="ds-time">
        <TwoDays setup={setup} s={s} />
        {s.work.length > 0 && <RecoveryWork s={s} />}
      </div>
      <div className="readouts">
        <Readout
          value={loss ?? '–'}
          label="data lost (RPO)"
          tone={loss === null ? 'neutral' : loss === 'nothing' ? 'good' : 'bad'}
        />
        <Readout
          value={!s.recovered ? '–' : loss === 'everything' ? 'for good' : span(downtime(s))}
          label="downtime (RTO)"
          tone={loss === 'everything' ? 'bad' : 'neutral'}
        />
      </div>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Something fails now"
        actions={[
          { label: 'The disk dies', event: { type: 'fail', kind: 'disk' } },
          { label: 'A migration drops a table', event: { type: 'fail', kind: 'drop' } },
          { label: 'The VM is lost', event: { type: 'fail', kind: 'vm' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Weaken or check the backups"
        actions={[
          { label: 'Cut the newest backup short', event: { type: 'spoil' } },
          { label: 'Test restore', event: { type: 'test' } },
          {
            label: s.stuck === null ? 'The archive refuses WAL' : 'Repair the archive',
            event: { type: 'archive' },
          },
        ]}
      />
    </SimColumns>
  )
}

const PROTECTIONS = [
  { value: 'dump', label: 'Nightly dump' },
  { value: 'wal', label: 'Base backup + WAL' },
  { value: 'replica', label: 'The same + replica' },
] as const

export default function DsRpoTimeline() {
  const [setup, setSetup] = useState<Setup>({ protection: 'dump', offsite: false })
  return (
    <VisualFrame id="ds-rpo-timeline">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Protection"
              options={PROTECTIONS}
              value={setup.protection}
              onChange={(protection) => setSetup({ ...setup, protection })}
            />
            <Toggle
              label="Keep backups off the VM"
              pressed={setup.offsite}
              onChange={(offsite) => setSetup({ ...setup, offsite })}
            />
          </div>
          <Outage key={JSON.stringify(setup)} setup={setup} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const CAUSE_OPTIONS = (Object.keys(CAUSES) as Cause[]).map((value) => ({
  value,
  label: CAUSES[value].label,
}))

/** Learn step 1: four different truths, one message. */
export function DsTimeoutUnknown() {
  const [cause, setCause] = useState<Cause>('request')
  const c = CAUSES[cause]
  return (
    <VisualFrame id="ds-timeout-unknown">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="What really happened"
            options={CAUSE_OPTIONS}
            value={cause}
            onChange={setCause}
          />
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Client" kind="process" stack>
                <Token id="call">Create namespace staging</Token>
                <Token id="seen" state="waiting" word="unknown">
                  no answer after {TIMEOUT_S} s
                </Token>
              </Place>
              <Place name="Polaris" kind="process" stack>
                <Token
                  id="truth"
                  rev={cause}
                  {...(c.done
                    ? { state: 'active' as const, word: c.word }
                    : { state: 'failed' as const, word: c.word })}
                >
                  {c.server}
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {c.done
              ? 'The namespace exists or will soon, but the client sees the same timeout.'
              : 'The namespace does not exist, and the client sees the same timeout.'}{' '}
            It can only ask again: does staging exist?
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: delete and insert by key, twice or more. */
export function DsRetryByKey() {
  return (
    <MiniView<RetryState, RetryEvent>
      id="ds-retry-by-key"
      machine={RETRY}
      label="Run"
      actions={(s) => [
        {
          label: s.done === 0 ? 'Delete by key' : 'Insert the batch',
          event: { type: 'statement' },
        },
        {
          label: s.done === 1 ? 'Crash here, then retry' : 'Run the model again',
          event: { type: 'again' },
        },
      ]}
    >
      {({ state: s }) => (
        <Place
          name="marts.fct_orders"
          kind="store"
          stack
          word={`run ${s.runs}`}
          empty="orders 501 to 503 are missing"
        >
          {s.copies > 0 &&
            BATCH.map((id) => (
              <Token
                key={id}
                id={`order-${id}`}
                {...(s.done === 2 && { state: 'new' as const, word: 'inserted' })}
              >
                order {id}
              </Token>
            ))}
          <Token id="count" rev={s.copies}>
            Readers count <strong>{s.copies * BATCH.length}</strong> of {BATCH.length} orders
          </Token>
        </Place>
      )}
    </MiniView>
  )
}

const DAY_TICKS = ['00', '06', '12', '18', '24', '30']
const hourCol = (h: number) => h / 6
const hhmm = (h: number) =>
  `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

/** Learn step 3: one failure, one arrow back and one forward. */
export function DsRpoRto() {
  const [failAt, setFailAt] = useState(16)
  const [size, setSize] = useState(30)
  const o = outage(failAt, size)
  return (
    <VisualFrame id="ds-rpo-rto">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="The disk dies at"
              min={7}
              max={23}
              value={failAt}
              onChange={setFailAt}
              format={hhmm}
            />
            <Slider
              label="Size of the database"
              min={10}
              max={100}
              step={10}
              value={size}
              onChange={setSize}
              format={(v) => `${v} GB`}
            />
          </div>
          <div className="ds-time">
            <Timeline
              label={`Hours of the day, a dump every ${DUMP_EVERY} hours`}
              ticks={DAY_TICKS}
            >
              <TimelineRow
                columns={DAY_TICKS.length}
                name="Dumps"
                spans={[]}
                marks={Array.from({ length: o.lastDump / DUMP_EVERY + 1 }, (_, i) => i)}
              />
              <TimelineRow
                columns={DAY_TICKS.length}
                name="Lost writes"
                word={span(o.lostH * 60)}
                spans={[{ from: hourCol(o.lastDump), to: hourCol(failAt), state: 'failed' }]}
              />
              <TimelineRow
                columns={DAY_TICKS.length}
                name="Down"
                word={span(o.downH * 60)}
                spans={[{ from: hourCol(failAt), to: hourCol(failAt + o.downH), state: 'waiting' }]}
              />
            </Timeline>
          </div>
          <p className="stepper__caption" aria-live="polite">
            Looking back from {hhmm(failAt)}, you lose{' '}
            {o.lostH === 0 ? 'almost nothing' : span(o.lostH * 60)}. More frequent dumps make that
            shorter. Looking forward, you are down until {hhmm(failAt + o.downH)}. A smaller
            database or a faster restore makes that shorter.
          </p>
          <p className="viz__note">
            Example: 30 min to react, then 30 min for every 10 GB of dump.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const CHECK_OPTIONS = (Object.keys(DUMP_CHECKS) as DumpCheck[]).map((value) => ({
  value,
  label: DUMP_CHECKS[value].label,
}))

/** Learn step 4: three checks of one bad dump. */
export function DsDumpChecks() {
  const [check, setCheck] = useState<DumpCheck>('list')
  const c = DUMP_CHECKS[check]
  return (
    <VisualFrame id="ds-dump-checks">
      {() => (
        <>
          <p className="viz__note">
            Last night pg_dump was killed before it had written every table. Which check notices?
          </p>
          <Choice
            label="Check the dump"
            options={CHECK_OPTIONS}
            value={check}
            onChange={setCheck}
          />
          <div className="ds-terminal">
            <CodePanel label="Terminal, example output" lines={c.lines} />
          </div>
          <p className="stepper__caption" aria-live="polite">
            <strong>{c.found ? '✕ Problem found.' : 'Looks fine.'}</strong> {c.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LOSS_OPTIONS = (Object.keys(LOSSES) as Loss[]).map((value) => ({
  value,
  label: LOSSES[value].label,
}))

/** Learn step 5: which copies survive which failure. */
export function DsCopiesSurvive() {
  const [loss, setLoss] = useState<Loss>('disk')
  return (
    <VisualFrame id="ds-copies-survive">
      {({ reducedMotion }) => (
        <>
          <Choice label="What goes wrong" options={LOSS_OPTIONS} value={loss} onChange={setLoss} />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {COPIES.map((c) => (
                <Place key={c.name} name={c.name} kind="store">
                  <Token
                    id={c.name}
                    rev={loss}
                    {...(c.usable[loss]
                      ? { state: 'active' as const, word: 'can help' }
                      : { state: 'failed' as const, word: 'cannot help' })}
                  >
                    {c.where}: {c.has[loss]}
                  </Token>
                </Place>
              ))}
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {LOSSES[loss].sum}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
