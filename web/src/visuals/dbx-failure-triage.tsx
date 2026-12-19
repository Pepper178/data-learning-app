import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { SYMPTOMS, TRIAGE, type Symptom } from './models/dbx-failure-triage'

export default function DbxFailureTriage() {
  const [symptom, setSymptom] = useState<Symptom>('start')
  const t = TRIAGE[symptom]

  return (
    <VisualFrame id="dbx-failure-triage">
      {() => (
        <>
          <div className="controls">
            <Choice label="Symptom" options={SYMPTOMS} value={symptom} onChange={setSymptom} />
          </div>
          <p className="viz__note">{t.why}.</p>
          <CodePanel label="What to do" lines={t.code} current={t.code.length - 1} />
          <div className="readouts">
            <Readout value={t.lookIn} label="look in" />
            <Readout value={t.cause} label="likely cause" />
            <Readout value={t.fix} label="first fix" tone="good" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
