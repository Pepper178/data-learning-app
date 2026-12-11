import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, ship, type Base, type Stages } from './models/docker-multistage'

const STAGES = [
  { value: 'single', label: 'One stage' },
  { value: 'multi', label: 'Build + runtime stages' },
] as const
const BASES = [
  { value: 'full', label: 'python:3.12.16' },
  { value: 'slim', label: 'python:3.12.16-slim' },
] as const

export default function DockerMultistage() {
  const [stages, setStages] = useState<Stages>('single')
  const [base, setBase] = useState<Base>('full')
  const [nonRoot, setNonRoot] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { stages, base, nonRoot }
  const r = ship(settings)
  const at = Math.min(step, r.steps.length - 1)
  const done = at === r.steps.length - 1
  const reset = () => setStep(0)

  return (
    <VisualFrame id="docker-multistage">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Dockerfile"
              options={STAGES}
              value={stages}
              onChange={(v) => {
                setStages(v)
                reset()
              }}
            />
            <Choice
              label="Runtime base image"
              options={BASES}
              value={base}
              onChange={(v) => {
                setBase(v)
                reset()
              }}
            />
            <Toggle
              label="Run as a non-root user"
              pressed={nonRoot}
              onChange={(v) => {
                setNonRoot(v)
                reset()
              }}
            />
          </div>
          <StepPlayer captions={r.steps.map((s) => s.text)} step={at} onStep={setStep} />
          <CodePanel label="Dockerfile" lines={code(settings)} current={r.steps[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? `about ${r.sizeMb} MB` : '…'}
              label="image size"
              tone={done ? (r.sizeMb > 500 ? 'bad' : 'good') : 'neutral'}
            />
            <Readout
              value={done ? r.tools.join(', ') : '…'}
              label="tools an attacker finds"
              tone={done ? (r.tools.includes('gcc') ? 'bad' : 'neutral') : 'neutral'}
            />
            <Readout
              value={done ? r.user : '…'}
              label="process user"
              tone={done ? (nonRoot ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
