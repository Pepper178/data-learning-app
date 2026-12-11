import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { access, CODE, type Action, type Who } from './models/ds-access-path'

const WHO = [
  { value: 'analyst', label: 'Analyst' },
  { value: 'engineer', label: 'Data engineer' },
  { value: 'dbt', label: 'dbt (Airflow)' },
  { value: 'metabase', label: 'Metabase' },
  { value: 'leaver', label: 'Leaver' },
] as const
const ACTIONS = [
  { value: 'read-rpt', label: 'Read rpt' },
  { value: 'read-marts', label: 'Read marts' },
  { value: 'write-marts', label: 'Write marts' },
] as const

export default function DsAccessPath() {
  const [who, setWho] = useState<Who>('analyst')
  const [action, setAction] = useState<Action>('read-marts')
  const [step, setStep] = useState(0)
  const r = access(who, action)
  const at = Math.min(step, r.checks.length - 1)
  const done = at === r.checks.length - 1

  return (
    <VisualFrame id="ds-access-path">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Who"
              options={WHO}
              value={who}
              onChange={(v) => {
                setWho(v)
                setStep(0)
              }}
            />
            <Choice
              label="Request"
              options={ACTIONS}
              value={action}
              onChange={(v) => {
                setAction(v)
                setStep(0)
              }}
            />
          </div>
          <p className="viz__note">
            <code>{r.sql}</code>
          </p>
          <StepPlayer captions={r.checks.map((c) => c.text)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Checks so far">
            {r.checks.slice(0, at + 1).map((c, i) => (
              <li key={i} className={`chip chip--wrap ${c.ok ? 'cat-1' : 'cat-4'}`}>
                {c.text}
                {c.ok ? ' ✓' : ' ✕'}
              </li>
            ))}
          </ol>
          <CodePanel
            label="Login and Ranger policies"
            lines={CODE}
            current={r.checks[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout
              value={done ? (r.allowed ? 'allowed' : 'denied') : '…'}
              label="result"
              tone={done ? (r.allowed ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
