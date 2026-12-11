import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, rollback, type Undo } from './models/gitops-rollback'

const UNDOS = [
  { value: 'revert', label: 'git revert' },
  { value: 'kubectl', label: 'kubectl rollout undo' },
  { value: 'argocd', label: 'argocd app rollback' },
] as const

export default function GitopsRollback() {
  const [undo, setUndo] = useState<Undo>('kubectl')
  const [autoSync, setAutoSync] = useState(true)
  const [step, setStep] = useState(0)
  const settings = { undo, autoSync }
  const r = rollback(settings)
  const at = Math.min(step, r.moments.length - 1)
  const m = r.moments[at] ?? r.moments[0]
  if (!m) return null
  const done = at === r.moments.length - 1

  return (
    <VisualFrame id="gitops-rollback">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Undo with"
              options={UNDOS}
              value={undo}
              onChange={(v) => {
                setUndo(v)
                setStep(0)
              }}
            />
            <Toggle
              label="Auto-sync with self-heal"
              pressed={autoSync}
              onChange={(v) => {
                setAutoSync(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={r.moments.map(
              (x) => `${x.when}: running ${x.running}, Git says ${x.git}, ${x.status}. ${x.why}.`,
            )}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Moments so far">
            {r.moments.slice(0, at + 1).map((x) => (
              <li
                key={x.when}
                className={`chip chip--wrap ${x.running === '8a1b0c2' ? 'cat-1' : 'cat-4'}`}
              >
                {x.when}: running {x.running}
              </li>
            ))}
          </ol>
          <CodePanel label="policy, undo and Git" lines={code(settings, m.git)} current={m.line} />
          <div className="readouts">
            <Readout
              value={done ? (r.goodAtEnd ? 'yes' : 'no') : '…'}
              label="good version running after the next commit"
              tone={done ? (r.goodAtEnd ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? (r.gitMatches ? 'yes' : 'no') : '…'}
              label="cluster matches Git"
              tone={done ? (r.gitMatches ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
