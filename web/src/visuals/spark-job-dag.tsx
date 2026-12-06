import { useState } from 'react'

import { Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CAPTIONS, dagState, totalTasks } from './models/spark-job-dag'

export default function SparkJobDag() {
  const [step, setStep] = useState(0)
  const s = dagState(step)

  return (
    <VisualFrame id="spark-job-dag">
      {() => (
        <>
          <p className="viz__stage">Your code</p>
          <pre className="viz__code">
            <code>{s.code.join('\n')}</code>
          </pre>
          <div className="boxes">
            <section className="box" aria-label="Logical plan">
              <h4 className="box__title">Logical plan (driver)</h4>
              <ol className="box__chips">
                {s.plan.map((p) => (
                  <li key={p} className="chip chip--wrap cat-1">
                    {p}
                  </li>
                ))}
              </ol>
            </section>
            <section className="box" aria-label="Executors">
              <h4 className="box__title">Executors</h4>
              <div className="box__chips">
                {!s.ran && <span className="box__empty">idle: nothing has run</span>}
                {s.stages.map((st) => (
                  <span key={st.name} className="chip chip--wrap cat-2">
                    {st.name}: {st.tasks.toLocaleString('en-US')} tasks ({st.ops.join(', ')})
                  </span>
                ))}
              </div>
            </section>
          </div>
          <div className="readouts">
            <Readout value={String(s.stages.length)} label="stages run" />
            <Readout value={totalTasks(s).toLocaleString('en-US')} label="tasks run" />
          </div>
          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
