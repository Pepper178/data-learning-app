import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, start, type Condition, type Run } from './models/ds-startup-order'

const CONDITIONS = [
  { value: 'service_started', label: 'service_started' },
  { value: 'service_healthy', label: 'service_healthy' },
] as const
const RUNS = [
  { value: 'first', label: 'First make up' },
  { value: 'second', label: 'Second make up' },
] as const

export default function DsStartupOrder() {
  const [condition, setCondition] = useState<Condition>('service_started')
  const [idempotent, setIdempotent] = useState(true)
  const [run, setRun] = useState<Run>('first')
  const [step, setStep] = useState(0)
  const settings = { condition, idempotent, run }
  const r = start(settings)
  const at = Math.min(step, r.events.length - 1)
  const done = at === r.events.length - 1
  const reset = () => setStep(0)

  return (
    <VisualFrame id="ds-startup-order">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="polaris-init waits for"
              options={CONDITIONS}
              value={condition}
              onChange={(v) => {
                setCondition(v)
                reset()
              }}
            />
            <Toggle
              label="Idempotent init"
              pressed={idempotent}
              onChange={(v) => {
                setIdempotent(v)
                reset()
              }}
            />
            <Choice
              label="Run"
              options={RUNS}
              value={run}
              onChange={(v) => {
                setRun(v)
                reset()
              }}
            />
          </div>
          <StepPlayer
            captions={r.events.map((e) => `${e.t} s: ${e.text}`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Start-up so far">
            {r.events.slice(0, at + 1).map((e, i) => (
              <li key={i} className={`chip chip--wrap ${e.ok ? 'cat-1' : 'cat-4'}`}>
                {e.t} s: {e.text}
                {e.ok ? '' : ' ✕'}
              </li>
            ))}
          </ol>
          <CodePanel label="compose.yml" lines={code(settings)} current={r.events[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? (r.ready ? 'ready' : `stuck at ${r.stuckAt}`) : '…'}
              label="platform"
              tone={done ? (r.ready ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
