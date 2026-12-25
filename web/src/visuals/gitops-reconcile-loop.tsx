import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, loop, type Mode } from './models/gitops-reconcile-loop'

const MODES = [
  { value: 'manual', label: 'Manual sync' },
  { value: 'automated', label: 'Automated sync' },
] as const

export default function GitopsReconcileLoop() {
  const [mode, setMode] = useState<Mode>('automated')
  const [selfHeal, setSelfHeal] = useState(false)
  const [prune, setPrune] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { mode, selfHeal, prune }
  const r = loop(settings)
  const at = Math.min(step, r.events.length - 1)
  const done = at === r.events.length - 1
  const auto = mode === 'automated'

  return (
    <VisualFrame id="gitops-reconcile-loop">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Sync policy"
              options={MODES}
              value={mode}
              onChange={(v) => {
                setMode(v)
                setStep(0)
              }}
            />
            {auto && (
              <>
                <Toggle
                  label="selfHeal"
                  pressed={selfHeal}
                  onChange={(v) => {
                    setSelfHeal(v)
                    setStep(0)
                  }}
                />
                <Toggle
                  label="prune"
                  pressed={prune}
                  onChange={(v) => {
                    setPrune(v)
                    setStep(0)
                  }}
                />
              </>
            )}
          </div>
          <StepPlayer
            captions={r.events.map((e) => `${e.text}: app ${e.status}, ${e.cluster}. ${e.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Events so far">
            {r.events.slice(0, at + 1).map((e, i) => (
              <li
                key={i}
                className={`chip chip--wrap ${e.status === 'Synced' ? 'cat-1' : 'cat-4'}`}
              >
                {e.text}: {e.status}
              </li>
            ))}
          </ol>
          <CodePanel
            label="orders-api Application"
            lines={code(settings)}
            current={r.events[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout
              value={done ? String(r.drift) : '…'}
              label="resources that differ from Git at the end"
              tone={done ? (r.drift === 0 ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
