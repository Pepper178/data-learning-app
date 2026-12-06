import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  CAPTIONS,
  CODE,
  DAY_ROWS,
  note,
  visible,
  type Write,
} from './models/airflow-idempotent-rerun'

const OPTIONS = [
  { value: 'append', label: 'Append' },
  { value: 'delete-insert', label: 'Delete, then insert' },
  { value: 'transaction', label: 'One transaction' },
] as const

export default function AirflowIdempotentRerun() {
  const [w, setW] = useState<Write>('append')
  const [step, setStep] = useState(0)
  const rows = visible(w, step)
  return (
    <VisualFrame id="airflow-idempotent-rerun">
      {() => (
        <>
          <div className="controls">
            <Choice label="Write" options={OPTIONS} value={w} onChange={setW} />
          </div>
          <pre className="viz__code">
            <code>{CODE[w]}</code>
          </pre>
          <div className="readouts">
            <Readout
              value={rows.toLocaleString('en-US')}
              label="rows readers see"
              tone={step >= 2 && rows !== DAY_ROWS ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(w, step)}
          </p>
          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
