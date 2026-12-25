import { CodePanel } from './kit/CodePanel'
import { Readout, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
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
  type WalRecord,
  type WalState,
} from './models/pg-wal-checkpoint'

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

/** Memory above, disk below: what a crash takes and what it leaves. */
function WalScene({ s, still }: { s: WalState; still: boolean }) {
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
        <Place name="WAL buffers" stack {...memory}>
          {inMemory.map((r) => (
            <RecordToken key={r.lsn} s={s} r={r} />
          ))}
        </Place>
      </div>
      <p className="viz__stage">Disk · survives a crash</p>
      <div className="boxes">
        <Place name="Data files" kind="store">
          {PAGES.map((id) => (
            <PageToken key={id} s={s} id={id} where="disk" />
          ))}
        </Place>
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
