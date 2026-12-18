import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, SCENARIOS, steps, type Scenario } from './models/copy-into-ledger'

const OPTIONS = (Object.keys(SCENARIOS) as Scenario[]).map((value) => ({
  value,
  label: SCENARIOS[value],
}))

export default function CopyIntoLedger() {
  const [scenario, setScenario] = useState<Scenario>('rerun')
  const [force, setForce] = useState(false)
  const [step, setStep] = useState(0)
  const all = steps(scenario, force)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const result = outcome(scenario, force)
  const lines = code(force)
  const run = all[at] ?? { loaded: [], skipped: [] }

  return (
    <VisualFrame id="copy-into-ledger">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Before run 2"
              options={OPTIONS}
              value={scenario}
              onChange={(v) => {
                setScenario(v)
                setStep(0)
              }}
            />
            <Toggle
              label="force = true on run 2"
              pressed={force}
              onChange={(v) => {
                setForce(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((s) => `${s.why}.`)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Files in this run">
            {run.loaded.map((f) => (
              <li key={`l-${f}`} className="chip chip--wrap cat-1">
                <span aria-hidden="true">＋ </span>
                {f} loaded
              </li>
            ))}
            {run.skipped.map((f) => (
              <li key={`s-${f}`} className="chip chip--wrap chip--faded">
                <span aria-hidden="true">✓ </span>
                {f} skipped
              </li>
            ))}
          </ol>
          <CodePanel label="The load job" lines={lines} current={lines.length - 1} />
          <div className="readouts">
            <Readout
              value={done ? result.rows.toLocaleString('en-US') : '…'}
              label="rows in payments"
            />
            <Readout
              value={done ? String(result.extra) : '…'}
              label="rows loaded twice"
              tone={done ? (result.extra > 0 ? 'bad' : 'good') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
