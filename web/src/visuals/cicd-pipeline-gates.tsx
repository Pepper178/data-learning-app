import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, run, type Failing, type State } from './models/cicd-pipeline-gates'

const FAILING = [
  { value: 'none', label: 'Nothing' },
  { value: 'lint', label: 'lint' },
  { value: 'test', label: 'test' },
  { value: 'scan', label: 'scan' },
] as const

const GOOD: readonly State[] = ['pass', 'merged', 'deployed']

export default function CicdPipelineGates() {
  const [failing, setFailing] = useState<Failing>('test')
  const [required, setRequired] = useState(false)
  const [buildOnce, setBuildOnce] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { failing, required, buildOnce }
  const r = run(settings)
  const at = Math.min(step, r.stages.length - 1)
  const done = at === r.stages.length - 1
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setStep(0)
    }

  return (
    <VisualFrame id="cicd-pipeline-gates">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Check that fails"
              options={FAILING}
              value={failing}
              onChange={reset(setFailing)}
            />
            <Toggle label="Required checks" pressed={required} onChange={reset(setRequired)} />
            <Toggle label="Build once" pressed={buildOnce} onChange={reset(setBuildOnce)} />
          </div>
          <StepPlayer
            captions={r.stages.map((s) => `${s.name}: ${s.state}. ${s.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Stages so far">
            {r.stages.slice(0, at + 1).map((s) => (
              <li
                key={s.id}
                className={`chip chip--wrap ${GOOD.includes(s.state) ? 'cat-1' : s.state === 'skipped' ? 'cat-3' : 'cat-4'}`}
              >
                {s.name}: {s.state}
              </li>
            ))}
          </ol>
          <CodePanel label="ci.yaml" lines={code(settings)} current={r.stages[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? (r.merged ? 'merged' : 'blocked') : '…'}
              label="the pull request"
              tone={done ? (r.merged && failing !== 'none' ? 'bad' : 'good') : 'neutral'}
            />
            <Readout
              value={
                done ? (r.prodTested === null ? 'no deploy' : r.prodTested ? 'yes' : 'no') : '…'
              }
              label="production runs the tested image"
              tone={done ? (r.prodTested === false ? 'bad' : 'good') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
