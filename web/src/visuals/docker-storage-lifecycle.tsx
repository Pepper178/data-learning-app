import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcomes, type Storage } from './models/docker-storage-lifecycle'

const STORAGE = [
  { value: 'layer', label: 'Writable layer' },
  { value: 'named', label: 'Named volume' },
  { value: 'bind', label: 'Bind mount' },
  { value: 'tmpfs', label: 'tmpfs' },
] as const

export default function DockerStorageLifecycle() {
  const [storage, setStorage] = useState<Storage>('layer')
  const [step, setStep] = useState(0)
  const settings = { storage }
  const all = outcomes(settings)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const kept = all.filter((o) => o.kept).length

  return (
    <VisualFrame id="docker-storage-lifecycle">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="The app writes uploads to"
              options={STORAGE}
              value={storage}
              onChange={(v) => {
                setStorage(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={all.map(
              (o) => `${o.command}: uploads ${o.kept ? 'kept' : 'lost'}. ${o.why}.`,
            )}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Operations so far">
            {all.slice(0, at + 1).map((o) => (
              <li key={o.event} className={`chip chip--wrap ${o.kept ? 'cat-1' : 'cat-4'}`}>
                {o.command}: {o.kept ? 'kept' : 'lost'}
              </li>
            ))}
          </ol>
          <CodePanel label="compose.yaml" lines={code(settings)} current={all[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? `${kept} of 5` : '…'}
              label="operations the uploads survive"
              tone={done ? (kept >= 4 ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
