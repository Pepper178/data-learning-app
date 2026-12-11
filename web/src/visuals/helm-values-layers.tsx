import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, layers, type DevEdit } from './models/helm-values-layers'

const EDITS = [
  { value: 'tag', label: 'image.tag' },
  { value: 'typo', label: 'image.tags (typo)' },
  { value: 'list', label: 'env list' },
] as const

export default function HelmValuesLayers() {
  const [edit, setEdit] = useState<DevEdit>('tag')
  const [reversed, setReversed] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { edit, reversed }
  const all = layers(settings)
  const at = Math.min(step, all.length - 1)
  const layer = all[at] ?? all[0]
  if (!layer) return null
  const now = layer.rendered
  const done = at === all.length - 1

  return (
    <VisualFrame id="helm-values-layers">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="The dev file sets"
              options={EDITS}
              value={edit}
              onChange={(v) => {
                setEdit(v)
                setStep(0)
              }}
            />
            <Toggle
              label="dev file listed first"
              pressed={reversed}
              onChange={(v) => {
                setReversed(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={all.map((l) => `${l.name}: ${l.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ul className="box__chips" aria-label="Values after this layer">
            <li className="chip chip--wrap">image.tag: {now.tag}</li>
            <li className="chip chip--wrap">memory request: {now.memory}</li>
            <li className="chip chip--wrap">env: {now.env.join(', ')}</li>
          </ul>
          <CodePanel
            label="Application and dev values"
            lines={code(settings)}
            current={layer.line}
          />
          <div className="readouts">
            <Readout
              value={done ? now.tag : '…'}
              label="image tag that ships"
              tone={done ? (now.tag === '9f3c2e1' ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? now.memory : '…'}
              label="memory request that ships"
              tone={done ? (now.memory === '1Gi' ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? String(now.env.length) : '…'}
              label="env variables that ship"
              tone={done ? (now.env.length === 2 ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
