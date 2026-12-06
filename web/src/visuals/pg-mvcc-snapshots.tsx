import { useState } from 'react'

import { Choice, Legend, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { captions, mvccState, visibleToT1, type Isolation } from './models/pg-mvcc-snapshots'

const LEVELS = [
  { value: 'read-committed', label: 'Read Committed' },
  { value: 'repeatable-read', label: 'Repeatable Read' },
] as const

export default function PgMvccSnapshots() {
  const [step, setStep] = useState(0)
  const [iso, setIso] = useState<Isolation>('read-committed')
  const s = mvccState(step, iso)
  const seen = visibleToT1(step, iso)

  return (
    <VisualFrame id="pg-mvcc-snapshots">
      {() => (
        <>
          <div className="controls">
            <Choice label="T1 isolation level" options={LEVELS} value={iso} onChange={setIso} />
          </div>
          <p className="viz__stage">inventory · product 7 · row versions</p>
          <div className="boxes">
            {s.versions.map((v) => (
              <section key={v.name} className="box" aria-label={`Version ${v.name}`}>
                <h4 className="box__title">
                  {v.name}: qty {v.qty}
                </h4>
                <div className="box__chips">
                  <span className="chip cat-1">xmin {v.xmin}</span>
                  {v.xmax && <span className="chip cat-3">xmax {v.xmax}</span>}
                  {v.pending && <span className="chip chip--faded cat-2">in progress</span>}
                  {v.name === seen && <span className="chip cat-4">T1 sees this</span>}
                </div>
              </section>
            ))}
          </div>

          <div className="readouts">
            <Readout
              value={s.t1Error ? 'serialization error' : s.t1Result}
              label="T1's last statement"
              tone={s.t1Error ? 'bad' : 'neutral'}
            />
            <Readout value={s.snapshot} label="T1's snapshot" />
          </div>
          {s.t1Error && <p className="viz__note">{s.t1Result}</p>}

          <StepPlayer captions={captions(iso)} step={step} onStep={setStep} />
          <Legend
            items={[
              { label: 'xmin: created by', swatch: 'sw-cat-1' },
              { label: 'xmax: deleted or updated by', swatch: 'sw-cat-3' },
              { label: 'visible to T1', swatch: 'sw-cat-4' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
