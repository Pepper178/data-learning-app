import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { decide, note, RULES, type Rule, type Up } from './models/airflow-trigger-rules'

const UP = [
  { value: 'success', label: 'success' },
  { value: 'failed', label: 'failed' },
  { value: 'skipped', label: 'skipped' },
] as const
const RULE_OPTIONS = RULES.map((r) => ({ value: r, label: r }))

export default function AirflowTriggerRules() {
  const [a, setA] = useState<Up>('success')
  const [b, setB] = useState<Up>('skipped')
  const [rule, setRule] = useState<Rule>('all_success')
  const outcome = decide(rule, [a, b])
  return (
    <VisualFrame id="airflow-trigger-rules">
      {() => (
        <>
          <div className="controls">
            <Choice label="Upstream A" options={UP} value={a} onChange={setA} />
            <Choice label="Upstream B" options={UP} value={b} onChange={setB} />
            <Choice label="Trigger rule" options={RULE_OPTIONS} value={rule} onChange={setRule} />
          </div>
          <div className="readouts">
            <Readout
              value={outcome}
              label="downstream task"
              tone={outcome === 'runs' ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(rule, outcome)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
