import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, trip, type Compute, type Place } from './models/dbx-platform-planes'

const COMPUTE = [
  { value: 'classic', label: 'Classic compute' },
  { value: 'serverless', label: 'Serverless' },
] as const

const PLACES: { id: Place; label: string }[] = [
  { id: 'browser', label: 'Your browser' },
  { id: 'control', label: 'Control plane (Databricks account)' },
  { id: 'compute', label: 'Compute plane' },
  { id: 'storage', label: 'Cloud storage (your data)' },
]

export default function DbxPlatformPlanes() {
  const [compute, setCompute] = useState<Compute>('classic')
  const [step, setStep] = useState(0)
  const t = trip(compute)
  const at = Math.min(step, t.hops.length - 1)
  const hop = t.hops[at]
  const active = new Set<Place>(hop ? [hop.from, hop.to] : [])

  return (
    <VisualFrame id="dbx-platform-planes">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Compute"
              options={COMPUTE}
              value={compute}
              onChange={(v) => {
                setCompute(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={t.hops.map((h) => `${h.what}.`)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Where the query is now">
            {PLACES.map((p) => (
              <li
                key={p.id}
                className={`chip chip--wrap ${active.has(p.id) ? 'cat-1' : 'chip--faded'}`}
              >
                {active.has(p.id) && <span aria-hidden="true">▶ </span>}
                {p.id === 'compute' ? `Compute plane (${t.computeAccount})` : p.label}
                {active.has(p.id) && (
                  <span className="visually-hidden"> (active in this step)</span>
                )}
              </li>
            ))}
          </ol>
          <CodePanel label="Query in a notebook cell" lines={code()} current={hop?.line ?? 0} />
          <div className="readouts">
            <Readout value={t.computeAccount} label="the compute machines run in" />
            <Readout value={t.dataStays} label="the orders files stay in" tone="good" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
