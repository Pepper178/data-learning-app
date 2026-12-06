import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { night, note, type Policy } from './models/k8s-cronjob-concurrency'

const OPTIONS = [
  { value: 'Allow', label: 'Allow' },
  { value: 'Forbid', label: 'Forbid' },
  { value: 'Replace', label: 'Replace' },
] as const

export default function K8sCronjobConcurrency() {
  const [policy, setPolicy] = useState<Policy>('Allow')
  const n = night(policy)
  return (
    <VisualFrame id="k8s-cronjob-concurrency">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="concurrencyPolicy"
              options={OPTIONS}
              value={policy}
              onChange={setPolicy}
            />
          </div>
          <ol className="box__chips" aria-label="Scheduled runs">
            {n.runs.map((r) => (
              <li key={r.time} className={`chip chip--wrap ${r.bad ? 'cat-3' : 'cat-4'}`}>
                {r.time}: {r.outcome}
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout
              value={String(n.maxConcurrent)}
              label="most runs at once"
              tone={n.maxConcurrent > 1 ? 'bad' : 'good'}
            />
            <Readout value={String(n.skipped)} label="runs skipped" />
            <Readout value={String(n.stopped)} label="runs stopped" />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(policy)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
