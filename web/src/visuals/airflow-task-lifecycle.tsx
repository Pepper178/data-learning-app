import { useState } from 'react'

import { Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { captions, rows, TASKS, tone } from './models/airflow-task-lifecycle'

export default function AirflowTaskLifecycle() {
  const [step, setStep] = useState(0)
  const [fail, setFail] = useState(false)
  const all = rows(fail)
  const row = all[Math.min(step, all.length - 1)] ?? all[0]
  const change = (f: boolean) => {
    setFail(f)
    setStep(0)
  }
  return (
    <VisualFrame id="airflow-task-lifecycle">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Make load fail" pressed={fail} onChange={change} />
          </div>
          <ol className="box__chips" aria-label="Task instances">
            {TASKS.map((t, i) => (
              <li key={t} className={`chip ${tone(row?.[i] ?? 'none')}`}>
                {t}: {row?.[i]}
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout value={row?.[1] ?? 'none'} label="load state" />
            <Readout
              value={row?.[2] ?? 'none'}
              label="report state"
              tone={row?.[2] === 'upstream_failed' ? 'bad' : 'neutral'}
            />
          </div>
          <StepPlayer captions={captions(fail)} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
