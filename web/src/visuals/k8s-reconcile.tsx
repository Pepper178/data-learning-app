import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CAPTIONS, FRAMES, running, type Event } from './models/k8s-reconcile'

const OPTIONS = [
  { value: 'delete', label: 'Delete a pod' },
  { value: 'node', label: 'Lose a node' },
  { value: 'scale', label: 'Scale to 5' },
] as const

export default function K8sReconcile() {
  const [event, setEvent] = useState<Event>('delete')
  const [step, setStep] = useState(0)
  const frames = FRAMES[event]
  const f = frames[Math.min(step, frames.length - 1)] ?? frames[0]
  const change = (v: Event) => {
    setEvent(v)
    setStep(0)
  }
  if (!f) return null
  return (
    <VisualFrame id="k8s-reconcile">
      {() => (
        <>
          <div className="controls">
            <Choice label="Event" options={OPTIONS} value={event} onChange={change} />
          </div>
          <ol className="box__chips" aria-label="Pods">
            {f.pods.map((p) => (
              <li
                key={p.name}
                className={`chip chip--wrap ${p.phase === 'Running' ? 'cat-4' : p.phase === 'Unknown' ? 'cat-3' : 'cat-2'}`}
              >
                {p.name} · {p.node} · {p.phase}
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout value={String(f.desired)} label="desired replicas" />
            <Readout
              value={String(running(f))}
              label="running replicas"
              tone={running(f) === f.desired ? 'good' : 'bad'}
            />
          </div>
          <StepPlayer captions={CAPTIONS[event]} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
