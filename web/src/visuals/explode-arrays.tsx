import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, steps, type Fn, STEP_LINES } from './models/explode-arrays'

const FNS = [
  { value: 'explode', label: 'explode' },
  { value: 'explode_outer', label: 'explode_outer' },
] as const

export default function ExplodeArrays() {
  const [fn, setFn] = useState<Fn>('explode')
  const [step, setStep] = useState(0)
  const all = steps(fn)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const rows = all[at]?.rows ?? []
  const result = outcome(fn)

  return (
    <VisualFrame id="explode-arrays">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Generator"
              options={FNS}
              value={fn}
              onChange={(v) => {
                setFn(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((s) => `${s.why}.`)} step={at} onStep={setStep} />
          <ul className="box__chips" aria-label="Rows after this step">
            {rows.map((r, i) => (
              <li
                key={`${r.order}-${i}`}
                className={`chip chip--wrap ${r.value === 'NULL' ? 'cat-4' : 'cat-1'}`}
              >
                {r.order}: {r.value}
              </li>
            ))}
          </ul>
          <CodePanel
            label="Tags into rows"
            lines={code(fn)}
            current={STEP_LINES[Math.max(0, at)] ?? 0}
          />
          <div className="readouts">
            <Readout value={String(rows.length)} label="rows now" />
            <Readout
              value={done ? `${result.ordersLeft} of 3` : '…'}
              label="orders still present"
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
