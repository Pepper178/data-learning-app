import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, run } from './models/argocd-sync-waves'

/** Answers to "Airflow started before its database was ready". */
const START = { 'in order': 'no', 'too early': 'yes', never: 'never started' } as const

export default function ArgocdSyncWaves() {
  const [childHealth, setChildHealth] = useState(true)
  const [vaultUnsealed, setVaultUnsealed] = useState(true)
  const [step, setStep] = useState(0)
  const settings = { childHealth, vaultUnsealed }
  const r = run(settings)
  const at = Math.min(step, r.waves.length - 1)
  const done = at === r.waves.length - 1

  return (
    <VisualFrame id="argocd-sync-waves">
      {() => (
        <>
          <div className="controls">
            <Toggle
              label="Health check for child apps"
              pressed={childHealth}
              onChange={(v) => {
                setChildHealth(v)
                setStep(0)
              }}
            />
            <Toggle
              label="Vault unsealed"
              pressed={vaultUnsealed}
              onChange={(v) => {
                setVaultUnsealed(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={r.waves.map((w) => `Wave ${w.wave}, ${w.apps}: ${w.outcome}. ${w.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Waves so far">
            {r.waves.slice(0, at + 1).map((w) => (
              <li
                key={w.wave}
                className={`chip chip--wrap ${w.outcome === 'healthy' ? 'cat-1' : w.outcome === 'not started' ? 'cat-3' : 'cat-4'}`}
              >
                {w.wave} {w.apps}: {w.outcome}
              </li>
            ))}
          </ol>
          <CodePanel
            label="root app and its children"
            lines={code(settings)}
            current={r.waves[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout
              value={done ? `${r.healthy} of 6` : '…'}
              label="waves healthy"
              tone={done ? (r.healthy === 6 ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? START[r.airflowStart] : '…'}
              label="Airflow started before its database was ready"
              tone={done ? (r.airflowStart === 'in order' ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
