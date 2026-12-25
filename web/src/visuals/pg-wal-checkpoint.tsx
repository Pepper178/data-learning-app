import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Slider, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { startAt, type Machine } from './kit/sim'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  currentLines,
  dirtyPages,
  hiddenVersion,
  lastLsn,
  machine,
  PAGES,
  toReplay,
  visibleQty,
  why,
  type PageId,
  type WalEvent,
  type WalRecord,
  type WalState,
} from './models/pg-wal-checkpoint'
import { LOAD_MB_PER_S, SIZES_GB, tune } from './models/pg-wal-tuning'

function PageToken({ s, id, where }: { s: WalState; id: PageId; where: 'buffers' | 'disk' }) {
  const page = s[where][id]
  if (!page) return null
  const dirty = where === 'buffers' && s.buffers[id]?.dirty
  const hidden = hiddenVersion(s, page)
  return (
    <Token
      id={`${where}-${id}`}
      rev={page.lsn}
      from={`${where === 'disk' ? 'buffers' : 'disk'}-${id}`}
      {...(dirty && { state: 'waiting', word: 'dirty' })}
    >
      <strong>page {id}</strong>
      <br />
      qty {visibleQty(s, page)}
      {hidden && (
        <>
          <br />
          qty {hidden.qty} by T{hidden.xid}, not committed
        </>
      )}
      <br />
      LSN {page.lsn}
    </Token>
  )
}

function recordText(r: WalRecord): string {
  switch (r.kind) {
    case 'update':
      return `T${r.xid} page ${r.page}: qty ${r.version.qty}${r.image ? ' + full page' : ''}`
    case 'commit':
      return `T${r.xid} COMMIT`
    case 'redo':
      return 'redo point'
    case 'checkpoint':
      return `checkpoint, redo ${r.redo}`
  }
}

function RecordToken({ s, r }: { s: WalState; r: WalRecord }) {
  const replaying = s.phase === 'replaying' && r.lsn === s.replayed
  return (
    <Token
      id={`wal-${r.lsn}`}
      rev={replaying ? 'replayed' : ''}
      {...(replaying && { state: 'active', word: 'replayed' })}
    >
      {r.lsn} · {recordText(r)}
    </Token>
  )
}

interface WalSceneProps {
  s: WalState
  still: boolean
  /** Leave the WAL out, for the step that comes before it is explained. */
  pagesOnly?: boolean
}

/** Memory above, disk below: what a crash takes and what it leaves. */
function WalScene({ s, still, pagesOnly = false }: WalSceneProps) {
  const memory =
    s.phase === 'crashed' ? ({ state: 'failed', word: 'lost', empty: 'nothing left' } as const) : {}
  const inMemory = s.wal.filter((r) => r.lsn > s.flushed)
  const old = s.wal.filter((r) => r.lsn < s.redo)
  const needed = s.wal.filter((r) => r.lsn >= s.redo && r.lsn <= s.flushed)
  return (
    <Scene still={still}>
      <p className="viz__stage">Memory · lost in a crash</p>
      <div className="boxes">
        <Place name="Shared buffers" {...memory}>
          {PAGES.filter((id) => s.buffers[id]).map((id) => (
            <PageToken key={id} s={s} id={id} where="buffers" />
          ))}
        </Place>
        {!pagesOnly && (
          <Place name="WAL buffers" stack {...memory}>
            {inMemory.map((r) => (
              <RecordToken key={r.lsn} s={s} r={r} />
            ))}
          </Place>
        )}
      </div>
      <p className="viz__stage">Disk · survives a crash</p>
      <div className="boxes">
        <Place name="Data files" kind="store">
          {PAGES.map((id) => (
            <PageToken key={id} s={s} id={id} where="disk" />
          ))}
        </Place>
        {!pagesOnly && (
          <Place name="WAL files (pg_wal)" kind="store" stack>
            {old.length > 0 && (
              <Token id="wal-old" rev={old.length} state="stale" word="not needed for recovery">
                {old.length} older {old.length === 1 ? 'record' : 'records'}
              </Token>
            )}
            {needed.map((r) => (
              <RecordToken key={r.lsn} s={s} r={r} />
            ))}
          </Place>
        )}
      </div>
    </Scene>
  )
}

function facts(s: WalState): Fact[] {
  const open = Object.entries(s.open).flatMap(([session, xid]) =>
    xid === undefined ? [] : [`T${xid} (${session})`],
  )
  return [
    { name: 'WAL written up to', value: `LSN ${lastLsn(s)}` },
    { name: 'WAL flushed to disk up to', value: `LSN ${s.flushed}` },
    { name: 'Redo point in pg_control', value: `LSN ${s.redo}` },
    { name: 'Open transactions', value: open.join(', ') || 'none' },
  ]
}

export default function PgWalCheckpoint() {
  const sim = useSim(machine)
  const s = sim.state
  const lost = s.crash?.lost.length ?? 0

  return (
    <VisualFrame id="pg-wal-checkpoint">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label="What the sessions run"
                lines={code(s.asyncCommit)}
                current={currentLines(sim.event)}
              />
              <Inspector
                label="Server internals"
                facts={facts(s)}
                before={sim.before && facts(sim.before)}
              />
              <div className="readouts">
                <Readout value={String(dirtyPages(s).length)} label="dirty pages in memory" />
                <Readout value={String(toReplay(s))} label="WAL records a crash would replay" />
                <Readout
                  value={String(lost)}
                  label="committed changes lost"
                  tone={lost > 0 ? 'bad' : s.crash ? 'good' : 'neutral'}
                />
              </div>
              <p className="viz__note">
                Example values. A real LSN is a byte offset in the WAL, such as 0/3A01F2C8.
              </p>
            </>
          }
        >
          <WalScene s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />

          {s.crash && s.crash.options.length > 1 && (
            <Predict
              question="after recovery, what do queries read?"
              options={s.crash.options}
              answer={s.crash.answer}
              prediction={s.crash.prediction}
              onPredict={(value) => sim.send({ type: 'predict', value })}
              revealed={s.crash.recovered}
              why={why(s.crash)}
            />
          )}

          <SimActions
            sim={sim}
            label="Break it"
            actions={[{ label: 'Crash the server', event: { type: 'crash' } }]}
          />
          <SimActions
            sim={sim}
            label="Session A"
            actions={[
              { label: 'UPDATE product 7', event: { type: 'update', session: 'A' } },
              { label: 'COMMIT A', event: { type: 'commit', session: 'A' } },
            ]}
          />
          <div className="sim-actions">
            <Toggle
              label="synchronous_commit = off"
              pressed={s.asyncCommit}
              onChange={(on) => sim.send({ type: 'set-async', on })}
            />
          </div>
          <SimActions
            sim={sim}
            label="Session B"
            actions={[
              { label: 'UPDATE product 9', event: { type: 'update', session: 'B' } },
              { label: 'COMMIT B', event: { type: 'commit', session: 'B' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Background processes"
            actions={[
              { label: 'WAL writer', event: { type: 'wal-writer' } },
              {
                label: s.checkpoint ? 'Continue checkpoint' : 'Start checkpoint',
                event: { type: 'checkpoint' },
              },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const UPDATE_A: WalEvent = { type: 'update', session: 'A' }
const COMMIT_A: WalEvent = { type: 'commit', session: 'A' }

/** The WAL has its own step next, so these notes speak of pages alone. */
const pages: Machine<WalState, WalEvent> = {
  ...machine,
  intro: 'Page 7 is only in its data file. Update product 7 and watch which copy changes.',
  step(s, e) {
    let out = machine.step(s, e)
    if (!out) return null
    if (e.type === 'update')
      return {
        ...out,
        note: `The page in shared buffers now says qty ${out.state.buffers[7]?.versions.at(-1)?.qty}. It is dirty: the data file still has the old page.`,
      }
    if (e.type === 'commit')
      return { ...out, note: 'The transaction committed, and the data file did not change.' }
    if (dirtyPages(s).length === 0) return null
    // One click here is a whole checkpoint.
    while (out?.state.checkpoint) out = machine.step(out.state, e) ?? out
    return {
      state: out.state,
      note: 'The checkpointer wrote the dirty pages to the data files. The page in memory is clean again, and stays cached.',
    }
  },
}

export function PgWalBuffers() {
  const sim = useSim(pages)
  return (
    <VisualFrame id="pg-wal-buffers">
      {({ reducedMotion }) => (
        <>
          <WalScene s={sim.state} still={reducedMotion} pagesOnly />
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'UPDATE product 7', event: UPDATE_A },
              { label: 'COMMIT', event: COMMIT_A },
              { label: 'Write dirty pages', event: { type: 'checkpoint' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const flushes = startAt(
  machine,
  [],
  'Try three updates with a COMMIT after each, then Reset and try three updates with one COMMIT. Compare the flushes.',
)

export function PgWalCommit() {
  const sim = useSim(flushes)
  const count = (type: WalEvent['type']) => sim.history.filter((h) => h.event.type === type).length
  return (
    <VisualFrame id="pg-wal-commit">
      {({ reducedMotion }) => (
        <>
          <WalScene s={sim.state} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Session A"
            actions={[
              { label: 'UPDATE product 7', event: UPDATE_A },
              { label: 'COMMIT', event: COMMIT_A },
            ]}
          />
          <div className="readouts">
            <Readout value={String(count('update'))} label="updates" />
            <Readout value={String(count('commit'))} label="WAL flushes waited for" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

const beforeCheckpoint = startAt(
  machine,
  [UPDATE_A, COMMIT_A, { type: 'update', session: 'B' }],
  'Two pages are dirty, and a crash now would replay WAL from redo point 1. Take the checkpoint one phase at a time.',
)

export function PgWalRedo() {
  const sim = useSim(beforeCheckpoint)
  const s = sim.state
  return (
    <VisualFrame id="pg-wal-redo">
      {({ reducedMotion }) => (
        <>
          <WalScene s={s} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              {
                label: s.checkpoint ? 'Continue checkpoint' : 'Start checkpoint',
                event: { type: 'checkpoint' },
              },
              { label: 'UPDATE product 7', event: UPDATE_A },
            ]}
          />
          <div className="readouts">
            <Readout value={`LSN ${s.redo}`} label="redo point in pg_control" />
            <Readout value={String(toReplay(s))} label="WAL records a crash would replay" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

export function PgWalTuning() {
  const [index, setIndex] = useState(0)
  const size = SIZES_GB[index] ?? 1
  const t = tune(size)
  return (
    <VisualFrame id="pg-wal-tuning">
      {() => (
        <>
          <Slider
            label="max_wal_size"
            min={0}
            max={SIZES_GB.length - 1}
            value={index}
            onChange={setIndex}
            format={(i) => `${SIZES_GB[i]} GB`}
          />
          <div className="readouts">
            <Readout
              value={`${t.interval} s`}
              label="between checkpoints"
              tone={t.warns ? 'bad' : 'neutral'}
            />
            <Readout value={String(t.timed)} label="num_timed in an hour" />
            <Readout
              value={String(t.requested)}
              label="num_requested in an hour"
              tone={t.requested > t.timed ? 'bad' : 'good'}
            />
            <Readout value={`${t.replayGb} GB`} label="most WAL a crash replays" />
          </div>
          <p className="stepper__caption" aria-live="polite">
            {t.requested > 0
              ? 'WAL volume starts the checkpoints, before the 5 min timer.'
              : 'The 5 min timer now starts every checkpoint. The price is more WAL to replay after a crash.'}
            {t.warns &&
              ` The log says: checkpoints are occurring too frequently (${t.interval} seconds apart).`}
          </p>
          <p className="viz__note">
            Example load: a steady {LOAD_MB_PER_S} MB of WAL per second, other settings at their
            defaults. A checkpoint starts at about half of max_wal_size, because WAL keeps growing
            while it runs.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const asyncCommit = startAt(
  machine,
  [{ type: 'set-async', on: true }, UPDATE_A],
  'synchronous_commit is off and T801 is open. Commit, then crash before or after the WAL writer runs.',
)

export function PgWalAsync() {
  const sim = useSim(asyncCommit)
  const s = sim.state
  const lost = s.crash?.lost.length ?? 0
  return (
    <VisualFrame id="pg-wal-async">
      {({ reducedMotion }) => (
        <>
          <WalScene s={s} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'COMMIT', event: COMMIT_A },
              { label: 'WAL writer flushes', event: { type: 'wal-writer' } },
              { label: 'Crash the server', event: { type: 'crash' } },
            ]}
          />
          <div className="readouts">
            <Readout value={String(s.acked.length)} label="commits the client saw succeed" />
            <Readout
              value={String(lost)}
              label="of them lost"
              tone={lost > 0 ? 'bad' : s.crash ? 'good' : 'neutral'}
            />
          </div>
          {s.crash && <p className="viz__note">{why(s.crash)}</p>}
        </>
      )}
    </VisualFrame>
  )
}
