import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, STEPS } from './models/git-folder-flow'

export default function GitFolderFlow() {
  const [step, setStep] = useState(0)
  const at = Math.min(step, STEPS.length - 1)
  const s = STEPS[at] ?? STEPS[0]
  if (!s) return null

  return (
    <VisualFrame id="git-folder-flow">
      {() => (
        <>
          <StepPlayer captions={STEPS.map((x) => `${x.why}.`)} step={at} onStep={setStep} />
          <ul className="box__chips" aria-label="Your Git folder">
            <li className="chip chip--wrap cat-1">Git folder on {s.branch}</li>
            {s.changes !== 'none' && (
              <li className="chip chip--wrap cat-4">uncommitted: clean_orders.py</li>
            )}
          </ul>
          <ul className="box__chips" aria-label="The remote repository">
            {s.remoteBranches.map((b) => (
              <li key={b} className="chip chip--wrap cat-2">
                remote: {b}
              </li>
            ))}
            {s.pr !== 'none' && (
              <li className={`chip chip--wrap ${s.pr === 'open' ? 'cat-3' : 'cat-1'}`}>
                pull request {s.pr}
              </li>
            )}
          </ul>
          <CodePanel label="The same steps with git" lines={CODE} current={s.line} />
          <div className="readouts">
            <Readout
              value={s.branch === 'main' ? 'main' : 'feature'}
              label="branch in the Git folder"
            />
            <Readout value={s.changes} label="uncommitted changes" />
            <Readout
              value={s.pr}
              label="pull request"
              tone={s.pr === 'merged' ? 'good' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
