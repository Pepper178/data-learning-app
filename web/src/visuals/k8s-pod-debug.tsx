import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { CASES, type Symptom } from './models/k8s-pod-debug'

const OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'pull', label: 'ImagePullBackOff' },
  { value: 'crash', label: 'CrashLoopBackOff' },
  { value: 'oom', label: 'Restarts' },
] as const

export default function K8sPodDebug() {
  const [symptom, setSymptom] = useState<Symptom>('pending')
  const c = CASES[symptom]
  return (
    <VisualFrame id="k8s-pod-debug">
      {() => (
        <>
          <div className="controls">
            <Choice label="Symptom" options={OPTIONS} value={symptom} onChange={setSymptom} />
          </div>
          <p className="viz__note">1. kubectl get pods</p>
          <pre className="viz__code">
            <code>{c.get}</code>
          </pre>
          <p className="viz__note">2. kubectl describe pod</p>
          <pre className="viz__code">
            <code>{c.describe}</code>
          </pre>
          <p className="viz__note">3. kubectl logs --previous</p>
          <pre className="viz__code">
            <code>{c.logs}</code>
          </pre>
          <div className="readouts">
            <Readout value={c.cause} label="cause" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
