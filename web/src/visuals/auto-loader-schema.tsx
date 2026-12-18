import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, MODE_LINE, outcome, steps, type Mode } from './models/auto-loader-schema'

const MODES = [
  { value: 'addNewColumns', label: 'addNewColumns' },
  { value: 'rescue', label: 'rescue' },
  { value: 'failOnNewColumns', label: 'failOnNewColumns' },
  { value: 'none', label: 'none (schema given)' },
] as const

export default function AutoLoaderSchema() {
  const [mode, setMode] = useState<Mode>('addNewColumns')
  const [step, setStep] = useState(0)
  const all = steps(mode)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const now = all[at] ?? { status: 'running', columns: [] }
  const result = outcome(mode)

  return (
    <VisualFrame id="auto-loader-schema">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Schema evolution mode"
              options={MODES}
              value={mode}
              onChange={(v) => {
                setMode(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((s) => `${s.why}.`)} step={at} onStep={setStep} />
          <p className="viz__note">
            Stream: <strong>{now.status}</strong>
          </p>
          <ul className="box__chips" aria-label="Columns in the bronze table">
            {now.columns.map((c) => (
              <li key={c} className={`chip chip--wrap ${c === 'coupon' ? 'cat-2' : 'cat-1'}`}>
                {c}
              </li>
            ))}
          </ul>
          <CodePanel label="The Auto Loader stream" lines={code(mode)} current={MODE_LINE} />
          <div className="readouts">
            <Readout value={done ? result.stream : '…'} label="the stream" />
            <Readout
              value={done ? result.couponGoesTo : '…'}
              label="coupon values end up in"
              tone={
                done
                  ? result.couponGoesTo === 'not loaded' || result.couponGoesTo === 'dropped'
                    ? 'bad'
                    : 'good'
                  : 'neutral'
              }
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
