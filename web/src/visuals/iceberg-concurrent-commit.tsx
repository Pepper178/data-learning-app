import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { captions, LABELS, outcome, type Other } from './models/iceberg-concurrent-commit'

const OPTIONS = (Object.keys(LABELS) as Other[]).map((value) => ({ value, label: LABELS[value] }))

export default function IcebergConcurrentCommit() {
  const [other, setOther] = useState<Other>('append')
  const [step, setStep] = useState(0)
  const o = outcome(other, step)
  const change = (v: Other) => {
    setOther(v)
    setStep(0)
  }
  return (
    <VisualFrame id="iceberg-concurrent-commit">
      {() => (
        <>
          <div className="controls">
            <Choice label="Job B" options={OPTIONS} value={other} onChange={change} />
          </div>
          <div className="readouts">
            <Readout
              value={o}
              label="outcome"
              tone={o === 'A fails' ? 'bad' : o === 'pending' ? 'neutral' : 'good'}
            />
          </div>
          <StepPlayer captions={captions(other)} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
