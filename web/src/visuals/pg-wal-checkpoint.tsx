import { useState } from 'react'

import { Legend, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { captions, CRASH_STEP, dirtyPages, toReplay, walState } from './models/pg-wal-checkpoint'

function chipClass(text: string): string {
  if (text.startsWith('checkpoint')) return 'chip cat-2'
  if (text.startsWith('rec')) return 'chip cat-4'
  if (text.endsWith('*')) return 'chip cat-3'
  return 'chip cat-1'
}

function Box({ name, items, empty }: { name: string; items: readonly string[]; empty: string }) {
  return (
    <section className="box" aria-label={name}>
      <h4 className="box__title">{name}</h4>
      <div className="box__chips">
        {items.length === 0 && <span className="box__empty">{empty}</span>}
        {items.map((t) => (
          <span key={t} className={chipClass(t)}>
            {t.endsWith('*') ? `${t.slice(0, -1)} dirty` : t}
          </span>
        ))}
      </div>
    </section>
  )
}

export default function PgWalCheckpoint() {
  const [step, setStep] = useState(0)
  const [syncOff, setSyncOff] = useState(false)
  const s = walState(step, syncOff)
  const crashed = step >= CRASH_STEP

  return (
    <VisualFrame id="pg-wal-checkpoint">
      {() => (
        <>
          <div className="controls">
            <Toggle label="synchronous_commit = off" pressed={syncOff} onChange={setSyncOff} />
          </div>
          <p className="viz__stage">Memory</p>
          <div className="boxes">
            <Box
              name="Shared buffers"
              items={s.buffers}
              empty={crashed && step === CRASH_STEP ? 'lost in the crash' : 'empty'}
            />
            <Box
              name="WAL buffers"
              items={s.walBuffers}
              empty={crashed ? 'lost in the crash' : 'empty'}
            />
          </div>
          <p className="viz__stage">Disk</p>
          <div className="boxes">
            <Box name="WAL files" items={s.walDisk} empty="empty" />
            <Box name="Data files" items={s.dataFiles} empty="empty" />
          </div>

          <div className="readouts">
            <Readout value={String(dirtyPages(s))} label="dirty pages in memory" />
            <Readout value={String(toReplay(s))} label="WAL records after the checkpoint" />
            <Readout
              value={String(s.lost)}
              label="committed changes lost"
              tone={s.lost > 0 ? 'bad' : crashed ? 'good' : 'neutral'}
            />
          </div>

          <StepPlayer captions={captions(syncOff)} step={step} onStep={setStep} />
          <Legend
            items={[
              { label: 'clean page', swatch: 'sw-cat-1' },
              { label: 'dirty page', swatch: 'sw-cat-3' },
              { label: 'WAL record', swatch: 'sw-cat-4' },
              { label: 'checkpoint', swatch: 'sw-cat-2' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
