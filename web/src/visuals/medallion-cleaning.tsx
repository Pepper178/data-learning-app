import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, STEP_LINES, steps, type NullPolicy } from './models/medallion-cleaning'

const POLICIES = [
  { value: 'drop', label: 'Drop them' },
  { value: 'keep', label: 'Keep with NULL' },
] as const

export default function MedallionCleaning() {
  const [policy, setPolicy] = useState<NullPolicy>('drop')
  const [step, setStep] = useState(0)
  const all = steps(policy)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const rows = all[at]?.rows ?? []
  const result = outcome(policy)

  return (
    <VisualFrame id="medallion-cleaning">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Rows with no valid amount"
              options={POLICIES}
              value={policy}
              onChange={(v) => {
                setPolicy(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((s) => `${s.why}.`)} step={at} onStep={setStep} />
          <ul className="box__chips" aria-label={at === 0 ? 'Bronze rows' : 'Rows after this step'}>
            {rows.map((r) => (
              <li
                key={r.id}
                className={`chip chip--wrap ${r.amount === 'NULL' || r.amount === 'n/a' || r.amount === '' || r.country === null ? 'cat-4' : 'cat-1'}`}
              >
                {r.id} · {r.amount === '' ? '(empty)' : r.amount} · {r.country ?? 'NULL'} · {r.day}
              </li>
            ))}
          </ul>
          <CodePanel
            label="Bronze to silver in SQL"
            lines={code(policy)}
            current={STEP_LINES[at] ?? 0}
          />
          <div className="readouts">
            <Readout value={done ? String(result.silverRows) : '…'} label="rows in silver" />
            <Readout value={done ? String(result.dropped) : '…'} label="rows dropped" />
            <Readout value={done ? String(result.nullAmounts) : '…'} label="NULL amounts kept" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
