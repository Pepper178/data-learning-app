import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, days, LABELS, outcome, type Pattern } from './models/dbx-ingestion-patterns'

const PATTERNS = (Object.keys(LABELS) as Pattern[]).map((value) => ({
  value,
  label: LABELS[value],
}))

export default function DbxIngestionPatterns() {
  const [pattern, setPattern] = useState<Pattern>('full')
  const [step, setStep] = useState(0)
  const all = days(pattern)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const result = outcome(pattern)
  const lines = code(pattern)
  const readSoFar = all.slice(0, at + 1).reduce((n, d) => n + d.read, 0)

  return (
    <VisualFrame id="dbx-ingestion-patterns">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Pattern"
              options={PATTERNS}
              value={pattern}
              onChange={(v) => {
                setPattern(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((d) => `${d.why}.`)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Files read each day">
            {all.slice(0, at + 1).map((d) => (
              <li key={d.day} className="chip chip--wrap cat-1">
                Day {d.day}: {d.read} of {d.total} files read
              </li>
            ))}
          </ol>
          <CodePanel
            label={`${LABELS[pattern]} in PySpark`}
            lines={lines}
            current={pattern === 'full' ? 0 : lines.length - 2}
          />
          <div className="readouts">
            <Readout value={String(readSoFar)} label="files read so far" />
            <Readout value={done ? result.freshness : '…'} label="new data shows up" />
            <Readout value={done ? result.compute : '…'} label="compute" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
