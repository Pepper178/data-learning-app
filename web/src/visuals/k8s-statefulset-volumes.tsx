import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CAPTIONS, members, type Kind } from './models/k8s-statefulset-volumes'

const OPTIONS = [
  { value: 'deployment', label: 'Deployment' },
  { value: 'statefulset', label: 'StatefulSet' },
] as const

export default function K8sStatefulsetVolumes() {
  const [kind, setKind] = useState<Kind>('deployment')
  const [step, setStep] = useState(0)
  const list = members(kind, step)
  const second = step === 2 ? list[1] : undefined
  return (
    <VisualFrame id="k8s-statefulset-volumes">
      {() => (
        <>
          <div className="controls">
            <Choice label="Run MinIO as" options={OPTIONS} value={kind} onChange={setKind} />
          </div>
          <ol className="box__chips" aria-label="Members">
            {list.map((m) => (
              <li
                key={m.name}
                className={`chip chip--wrap ${m.data === 'empty' ? 'cat-3' : 'cat-4'}`}
              >
                {m.name} · {m.volume} · {m.data}
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout value={second?.name ?? '-'} label="replacement name" />
            <Readout
              value={second ? (second.data === 'empty' ? 'lost' : 'kept') : '-'}
              label="its data"
              tone={second?.data === 'empty' ? 'bad' : 'neutral'}
            />
          </div>
          <StepPlayer captions={CAPTIONS} step={step} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
