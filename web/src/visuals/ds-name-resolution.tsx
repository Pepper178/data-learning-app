import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, resolve, type Caller, type Target } from './models/ds-name-resolution'

const CALLERS = [
  { value: 'laptop', label: 'Laptop' },
  { value: 'pod', label: 'Pod (airflow)' },
  { value: 'compose', label: 'Compose container' },
] as const

const TARGETS = [
  { value: 'short', label: 'silo' },
  { value: 'namespaced', label: 'silo.storage' },
  { value: 'public', label: 'public host' },
] as const

export default function DsNameResolution() {
  const [caller, setCaller] = useState<Caller>('pod')
  const [target, setTarget] = useState<Target>('short')
  const [step, setStep] = useState(0)
  const r = resolve(caller, target)
  const at = Math.min(step, r.steps.length - 1)
  const done = at === r.steps.length - 1

  return (
    <VisualFrame id="ds-name-resolution">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Caller"
              options={CALLERS}
              value={caller}
              onChange={(v) => {
                setCaller(v)
                setStep(0)
              }}
            />
            <Choice
              label="Name"
              options={TARGETS}
              value={target}
              onChange={(v) => {
                setTarget(v)
                setStep(0)
              }}
            />
          </div>
          <p className="viz__note">
            Looking up <code>{r.name}</code>
          </p>
          <StepPlayer captions={r.steps.map((s) => s.text)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Lookups so far">
            {r.steps.slice(0, at + 1).map((s, i) => (
              <li
                key={i}
                className={`chip chip--wrap ${s.ok === false ? 'cat-4' : s.ok ? 'cat-1' : 'cat-2'}`}
              >
                {s.text}
                {s.ok === false ? ' ✕' : s.ok ? ' ✓' : ''}
              </li>
            ))}
          </ol>
          <CodePanel
            label={CODE[caller].label}
            lines={CODE[caller].lines}
            current={r.steps[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout
              value={done ? r.result : '…'}
              label="answer"
              tone={done ? (r.ok ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
