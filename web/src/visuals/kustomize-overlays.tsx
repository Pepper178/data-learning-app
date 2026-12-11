import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { builds, code, type Env } from './models/kustomize-overlays'

const ENVS = [
  { value: 'dev', label: 'overlays/dev' },
  { value: 'prod', label: 'overlays/prod' },
] as const

export default function KustomizeOverlays() {
  const [env, setEnv] = useState<Env>('prod')
  const [generator, setGenerator] = useState(true)
  const [step, setStep] = useState(0)
  const settings = { env, generator }
  const all = builds(settings)
  const at = Math.min(step, all.length - 1)
  const b = all[at] ?? all[0]
  if (!b) return null
  const done = at === all.length - 1

  return (
    <VisualFrame id="kustomize-overlays">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Build"
              options={ENVS}
              value={env}
              onChange={(v) => {
                setEnv(v)
                setStep(0)
              }}
            />
            <Toggle
              label="configMapGenerator"
              pressed={generator}
              onChange={(v) => {
                setGenerator(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={all.map((x) => `${x.name}: ${x.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ul className="box__chips" aria-label="Rendered output after this step">
            <li className="chip chip--wrap">replicas: {b.replicas}</li>
            <li className="chip chip--wrap">image: {b.image}</li>
            <li className="chip chip--wrap">config: {b.config}</li>
          </ul>
          <CodePanel
            label={`overlays/${env}/kustomization.yaml`}
            lines={code(settings, done)}
            current={b.line}
          />
          <div className="readouts">
            <Readout
              value={done ? (generator ? 'yes' : 'no') : '…'}
              label="running pods see the new LOG_LEVEL"
              tone={done ? (generator ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
