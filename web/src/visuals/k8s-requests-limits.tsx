import { useState } from 'react'

import { Readout, Slider } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { NODE_GIB, note, pack } from './models/k8s-requests-limits'

export default function K8sRequestsLimits() {
  const [use, setUse] = useState(8)
  const n = pack(use)
  const tone = (s: string) => (s === 'Running' ? 'good' : 'bad')
  return (
    <VisualFrame id="k8s-requests-limits">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Memory each executor uses"
              min={4}
              max={14}
              value={use}
              onChange={setUse}
              format={(v) => `${v} GiB`}
            />
          </div>
          <div className="readouts">
            <Readout value={n.postgres} label="postgres (Guaranteed)" tone={tone(n.postgres)} />
            <Readout value={n.executors} label="2 executors (Burstable)" tone={tone(n.executors)} />
            <Readout value={n.notebook} label="notebook (BestEffort)" tone={tone(n.notebook)} />
            <Readout value={`${n.usedGib} of ${NODE_GIB} GiB`} label="node memory in use" />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(n, use)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
