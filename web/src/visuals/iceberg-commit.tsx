import { useState } from 'react'

import { Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { at, CAPTIONS } from './models/iceberg-commit'

export default function IcebergCommit() {
  const [step, setStep] = useState(0)
  const s = at(step)
  const done = step >= CAPTIONS.length - 1
  return (
    <VisualFrame id="iceberg-commit">
      {() => (
        <>
          <section className="box" aria-label="Files written by this commit">
            <h4 className="box__title">Written by the append</h4>
            <ol className="box__chips">
              {s.written.length === 0 && <li className="box__empty">nothing yet</li>}
              {s.written.map((f) => (
                <li key={f} className={`chip chip--wrap ${done ? 'cat-4' : 'cat-2 chip--faded'}`}>
                  {f}
                </li>
              ))}
            </ol>
          </section>
          <div className="readouts">
            <Readout value={s.pointer} label="catalog pointer" />
            <Readout value={s.visibleFiles.toLocaleString('en-US')} label="files readers see" />
          </div>
          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
