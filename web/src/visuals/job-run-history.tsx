import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, judge, RUNS, type Pattern } from './models/job-run-history'

const PATTERNS = [
  { value: 'spike', label: 'One slow run' },
  { value: 'trend', label: 'Slowly slower' },
  { value: 'step', label: 'A sudden jump' },
] as const

export default function JobRunHistory() {
  const [pattern, setPattern] = useState<Pattern>('spike')
  const runs = RUNS[pattern]
  const max = Math.max(...runs)
  const v = judge(pattern)

  return (
    <VisualFrame id="job-run-history">
      {() => (
        <>
          <div className="controls">
            <Choice label="Run history" options={PATTERNS} value={pattern} onChange={setPattern} />
          </div>
          <ol className="bars" aria-label="Duration of the last 12 runs, oldest first">
            {runs.map((m, i) => (
              <li key={i} className="bar-row">
                <span className="bar-row__name">run {i + 1}</span>
                <span className="bar-row__track" aria-hidden="true">
                  <span
                    className={`bar-row__fill${i === runs.length - 1 ? ' is-hot' : ''}`}
                    style={{ width: `${((m / max) * 100).toFixed(1)}%` }}
                  />
                </span>
                <span className="bar-row__value">{m} min</span>
              </li>
            ))}
          </ol>
          <p className="viz__note">{v.next}.</p>
          <CodePanel label="Run times from a system table" lines={CODE} current={2} />
          <div className="readouts">
            <Readout value={`${v.baseline} min`} label="baseline: median of runs 1–11" />
            <Readout value={`${v.latest} min`} label="latest run" />
            <Readout value={`+${v.change}%`} label="against the baseline" tone="bad" />
            <Readout value={v.kind} label="pattern" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
