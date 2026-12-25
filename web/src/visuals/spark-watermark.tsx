import { useState } from 'react'

import { Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { captions, run } from './models/spark-watermark'

export default function SparkWatermark() {
  const [step, setStep] = useState(0)
  const [wm, setWm] = useState(true)
  const s = run(step, wm)

  return (
    <VisualFrame id="spark-watermark">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Watermark 10 minutes" pressed={wm} onChange={setWm} />
          </div>
          <div className="boxes boxes--3">
            <section className="box" aria-label="Events in this batch">
              <h4 className="box__title">Batch {s.batch} events</h4>
              <div className="box__chips">
                {s.events.length === 0 && <span className="box__empty">no new events</span>}
                {s.events.map((e) => (
                  <span key={e.time} className={`chip ${e.late ? 'cat-3 chip--faded' : 'cat-1'}`}>
                    {e.time}
                    {e.late ? ' dropped' : ''}
                  </span>
                ))}
              </div>
            </section>
            <section className="box" aria-label="State">
              <h4 className="box__title">State: open windows</h4>
              <div className="box__chips">
                {s.state.map((w) => (
                  <span key={w.window} className="chip cat-2">
                    {w.window}: {w.count}
                  </span>
                ))}
              </div>
            </section>
            <section className="box" aria-label="Written to the sink">
              <h4 className="box__title">Written this batch</h4>
              <div className="box__chips">
                {s.emitted.length === 0 && <span className="box__empty">nothing</span>}
                {s.emitted.map((w) => (
                  <span key={w.window} className="chip cat-4">
                    {w.window}: {w.count}
                  </span>
                ))}
              </div>
            </section>
          </div>
          <div className="readouts">
            <Readout value={s.watermark ?? 'none'} label="watermark" />
            <Readout value={s.lateWatermark ?? 'none'} label="late rows judged by" />
            <Readout value={String(s.state.length)} label="windows in state" />
            <Readout value={String(s.dropped)} label="late events dropped" />
          </div>
          <StepPlayer captions={captions(wm)} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
