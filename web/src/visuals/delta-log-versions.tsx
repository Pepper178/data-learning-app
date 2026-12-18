import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, steps, type Read } from './models/delta-log-versions'

const READS = [
  { value: 'latest', label: 'Read latest' },
  { value: 'version1', label: 'VERSION AS OF 1' },
  { value: 'restore1', label: 'RESTORE to 1' },
] as const

export default function DeltaLogVersions() {
  const [read, setRead] = useState<Read>('version1')
  const [vacuum, setVacuum] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { read, vacuum }
  const all = steps(settings)
  const at = Math.min(step, all.length - 1)
  const done = at === all.length - 1
  const result = outcome(settings)
  const commits = all.slice(0, at + 1).filter((c) => c.version !== null)

  return (
    <VisualFrame id="delta-log-versions">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Last statement"
              options={READS}
              value={read}
              onChange={(v) => {
                setRead(v)
                setStep(0)
              }}
            />
            <Toggle
              label="VACUUM after 8 days"
              pressed={vacuum}
              onChange={(v) => {
                setVacuum(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={all.map((c) => `${c.why}.`)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="Commits in _delta_log">
            {commits.map((c) => (
              <li key={c.version} className="chip chip--wrap cat-1">
                {String(c.version).padStart(5, '0')}.json
                {c.adds.length > 0 && ` +${c.adds.join(' +')}`}
                {c.removes.length > 0 && ` −${c.removes.join(' −')}`}
              </li>
            ))}
          </ol>
          <CodePanel label="SQL on the orders table" lines={code(settings)} current={at} />
          <div className="readouts">
            <Readout
              value={
                done ? (result.rows === null ? 'fails' : result.rows.toLocaleString('en-US')) : '…'
              }
              label="orders the last statement reads or leaves"
              tone={done ? (result.rows === null ? 'bad' : 'good') : 'neutral'}
            />
            <Readout value={done ? String(result.latest) : '…'} label="latest table version" />
            <Readout
              value={done ? String(result.filesOnStorage) : '…'}
              label="data files left on storage"
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
