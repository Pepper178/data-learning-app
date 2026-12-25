import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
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
  age,
  AUTOVACUUM_THRESHOLD,
  CODE,
  currentLines,
  dead,
  FREEZE_MAX_AGE,
  horizon,
  kept,
  machine,
  num,
  readerQty,
  tupleState,
  verbose,
  type Tuple,
  type TupleState,
  type VacuumState,
} from './models/pg-vacuum-horizon'
import {
  BLOCKERS,
  cost,
  looksPast,
  maxMbPerS,
  POINTS_PER_PAGE,
  SCALE_FACTORS,
  SLEEP_MS,
  TABLE_ROWS,
  trigger,
  XID_AGES,
  type Blocker,
  type ScaleFactor,
} from './models/pg-vacuum-views'

const STATE: Record<TupleState, { state?: PartState; word: string }> = {
  live: { word: 'live' },
  removable: { state: 'stale', word: 'dead, can go' },
  kept: { state: 'waiting', word: 'dead, B may need it' },
}

function TupleToken({ s, t }: { s: VacuumState; t: Tuple }) {
  return (
    <Token id={`${t.product}-${t.xmin}`} rev={`${t.xmax} ${t.frozen}`} {...STATE[tupleState(s, t)]}>
      product {t.product}: qty {t.qty}
      <br />
      xmin {t.xmin}
      {t.frozen && ' (frozen)'}
      {t.xmax !== null && `, xmax ${num(t.xmax)}`}
    </Token>
  )
}

function TablePages({ s }: { s: VacuumState }) {
  return (
    <>
      <p className="viz__stage">Disk · file of table inventory</p>
      <div className="boxes boxes--3">
        {s.pages.map((page, i) => {
          const free = page.filter((t) => t === null).length
          return (
            <Place key={i} name={`Page ${i}`} kind="store" stack>
              {page.map((t) => t && <TupleToken key={`${t.product}-${t.xmin}`} s={s} t={t} />)}
              {free > 0 && (
                <span className="box__empty">
                  free space for {free} {free === 1 ? 'version' : 'versions'}
                </span>
              )}
            </Place>
          )
        })}
      </div>
    </>
  )
}

function VacuumScene({ s, still }: { s: VacuumState; still: boolean }) {
  return (
    <Scene still={still}>
      <p className="viz__stage">Who decides what can go</p>
      <div className="boxes">
        <Place
          name="Session B"
          kind="process"
          empty="no open transaction"
          {...(s.reader !== null && { state: 'waiting', word: 'idle in transaction' })}
        >
          {s.reader !== null && (
            <Token id="snapshot">
              backend_xmin {num(s.reader)}
              <br />
              still reads qty {readerQty(s)}
            </Token>
          )}
        </Place>
        <Place
          name="Vacuum"
          kind="process"
          empty="not running"
          {...(s.vacuum && {
            state: 'active',
            word: s.vacuum.auto ? 'autovacuum runs' : 'runs',
          })}
        >
          {s.vacuum && (
            <Token id="cutoff" from="snapshot">
              removable cutoff {num(s.vacuum.cutoff)}
            </Token>
          )}
        </Place>
      </div>
      <TablePages s={s} />
    </Scene>
  )
}

function facts(s: VacuumState): Fact[] {
  return [
    { name: 'Next xid', value: num(s.nextXid) },
    { name: 'xmin horizon', value: num(horizon(s)) },
    { name: 'n_dead_tup', value: String(dead(s).length) },
    { name: 'Autovacuum starts above', value: `${AUTOVACUUM_THRESHOLD} dead` },
    { name: 'age(relfrozenxid)', value: num(age(s)) },
    { name: 'autovacuum_freeze_max_age', value: num(FREEZE_MAX_AGE) },
  ]
}

export default function PgVacuumHorizon() {
  const sim = useSim(machine)
  const s = sim.state
  const held = kept(s).length

  return (
    <VisualFrame id="pg-vacuum-horizon">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label="What the sessions run"
                lines={CODE}
                current={currentLines(sim.event)}
              />
              {s.report && (
                <CodePanel label="Last VACUUM (VERBOSE), shortened" lines={verbose(s.report)} />
              )}
              <Inspector
                label="Server internals"
                facts={facts(s)}
                before={sim.before && facts(sim.before)}
              />
              <div className="readouts">
                <Readout value={String(s.pages.length)} label="pages in the file" />
                <Readout
                  value={String(held)}
                  label="dead versions vacuum must keep"
                  tone={held > 0 ? 'bad' : 'good'}
                />
              </div>
              <p className="viz__note">
                Example values. This table sets autovacuum_vacuum_threshold to 2 and its scale
                factor to 0, so you can reach the limit.
              </p>
            </>
          }
        >
          <VacuumScene s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />

          {s.question && (
            <Predict
              question="how many of the dead versions will this vacuum remove?"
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
            actions={[
              { label: 'B: open a transaction', event: { type: 'open' } },
              { label: 'B: end it', event: { type: 'close' } },
              { label: 'Use 500 million xids', event: { type: 'xids' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Session A"
            actions={[
              { label: 'UPDATE product 7', event: { type: 'update', product: 7 } },
              { label: 'UPDATE product 9', event: { type: 'update', product: 9 } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Cleanup"
            actions={[
              { label: s.vacuum ? 'Finish the vacuum' : 'VACUUM', event: { type: 'vacuum' } },
              { label: 'Autovacuum wakes up', event: { type: 'autovacuum' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const sell = { type: 'update', product: 7 } as const
const bloated = startAt(
  // One click is a whole vacuum here.
  {
    ...machine,
    step: (s, e) => {
      const out = machine.step(s, e)
      return (out && e.type === 'vacuum' && machine.step(out.state, e)) || out
    },
  },
  [sell, sell, sell, sell, sell, sell],
  'Six updates left six dead versions. Run VACUUM and look at the file, then update again. VACUUM FULL is the one that shrinks it.',
)

export function PgVacuumReuse() {
  const sim = useSim(bloated)
  return (
    <VisualFrame id="pg-vacuum-reuse">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <TablePages s={sim.state} />
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'VACUUM', event: { type: 'vacuum' }, when: dead(sim.state).length > 0 },
              { label: 'UPDATE product 7', event: sell },
              { label: 'VACUUM FULL', event: { type: 'full' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const BLOCKER_OPTIONS = (Object.keys(BLOCKERS) as Blocker[]).map((value) => ({
  value,
  label: BLOCKERS[value].label,
}))

export function PgVacuumBlockers() {
  const [blocker, setBlocker] = useState<Blocker>('session')
  const b = BLOCKERS[blocker]
  return (
    <VisualFrame id="pg-vacuum-blockers">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="What holds the horizon at xid 1200?"
              options={BLOCKER_OPTIONS}
              value={blocker}
              onChange={setBlocker}
            />
          </div>
          <CodePanel label="Look here" lines={b.sql} />
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {b.row.map(([name, value]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{value === '1200' ? <strong>1200, the oldest xid</strong> : value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="viz__note" aria-live="polite">
            {b.fix} Example values.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FACTORS = SCALE_FACTORS.map((value) => ({ value, label: value }))

export function PgAutovacuumTrigger() {
  const [index, setIndex] = useState(3)
  const [factor, setFactor] = useState<ScaleFactor>('0.2')
  const [cap, setCap] = useState(false)
  const rows = TABLE_ROWS[index] ?? TABLE_ROWS[0]
  const limit = trigger(rows, factor, cap)
  const days = Math.round(limit / 3_000_000)
  const capped = limit < trigger(rows, factor, false)
  return (
    <VisualFrame id="pg-autovacuum-trigger">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Rows in the table"
              min={0}
              max={TABLE_ROWS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => num(TABLE_ROWS[i] ?? 0)}
            />
            <Choice
              label="autovacuum_vacuum_scale_factor"
              options={FACTORS}
              value={factor}
              onChange={setFactor}
            />
            <Toggle label="PostgreSQL 18 cap" pressed={cap} onChange={setCap} />
          </div>
          <div className="readouts">
            <Readout
              value={limit < 1e8 ? num(limit) : `${num(Math.round(limit / 1e5) / 10)} million`}
              label="dead tuples before autovacuum starts"
            />
            <Readout
              value={limit < 3_000_000 ? 'under 1 day' : `${num(days)} day${days === 1 ? '' : 's'}`}
              label="to collect them, at 3 million updates a day"
              tone={limit > 21_000_000 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="stepper__caption" aria-live="polite">
            {capped
              ? 'autovacuum_vacuum_max_threshold caps the trigger at 100 million.'
              : `50 + ${factor} × ${num(rows)} = ${num(limit)}.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

export function PgVacuumCost() {
  const sim = useSim(cost)
  const s = sim.state
  const full = s.balance >= s.limit
  return (
    <VisualFrame id="pg-vacuum-cost">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Autovacuum worker"
              kind="process"
              {...(full && { state: 'waiting', word: 'must sleep' })}
            >
              <Token id="budget" rev={s.balance}>
                {s.balance} of {s.limit} points used
              </Token>
              <Token id="pages" rev={s.pages}>
                {s.pages} pages cleaned, {s.sleeps} {s.sleeps === 1 ? 'sleep' : 'sleeps'}
              </Token>
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'Clean pages', event: { type: 'work' as const } },
              { label: `Sleep ${SLEEP_MS} ms`, event: { type: 'sleep' as const } },
              {
                label: s.limit === 200 ? 'Raise the limit to 1000' : 'Lower the limit to 200',
                event: { type: 'limit' as const },
              },
            ]}
          />
          <div className="readouts">
            <Readout value={String(Math.ceil(s.limit / POINTS_PER_PAGE))} label="pages per round" />
            <Readout value={`${maxMbPerS(s.limit)} MB/s`} label="at most, however fast the disk" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

export function PgXidWraparound() {
  const [index, setIndex] = useState(2)
  const [frozen, setFrozen] = useState(false)
  const billions = XID_AGES[index] ?? 1
  const past = looksPast(billions, frozen)
  return (
    <VisualFrame id="pg-xid-wraparound">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Transactions since the row was inserted"
              min={0}
              max={XID_AGES.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => `${XID_AGES[i]} billion`}
            />
            <Toggle label="Row is frozen" pressed={frozen} onChange={setFrozen} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="inventory, page 0" kind="store" stack>
              <Token
                id="row"
                rev={String(past)}
                {...(past
                  ? { word: 'visible' }
                  : ({ state: 'failed', word: 'invisible' } as const))}
              >
                product 7: qty 10, xmin 790{frozen && ' (frozen)'}
              </Token>
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {frozen
              ? 'Frozen: nobody compares xmin any more. The row is visible to everyone, at any age.'
              : past
                ? `xmin is ${billions} billion behind the current xid. That is under 2.1 billion, so it counts as past.`
                : `xmin is more than 2.1 billion behind, so the 32-bit comparison puts it in the future. The row is on the page, but no query sees it.`}
          </p>
          <p className="viz__note">
            This shows what the limit protects you from. A real server stops assigning xids 3
            million before that point.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
