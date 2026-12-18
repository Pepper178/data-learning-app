import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  focusLine,
  simulate,
  why,
  type Source,
  type Trigger,
} from './models/job-trigger-timeline'

const TRIGGERS = [
  { value: 'daily', label: 'Daily at 06:00' },
  { value: 'hourly', label: 'Hourly' },
  { value: 'file', label: 'File arrival' },
  { value: 'table', label: 'Table update' },
  { value: 'continuous', label: 'Continuous' },
] as const

const SOURCES = [
  { value: 'files', label: 'Files in a volume' },
  { value: 'table', label: 'A table commit' },
] as const

export default function JobTriggerTimeline() {
  const [trigger, setTrigger] = useState<Trigger>('daily')
  const [source, setSource] = useState<Source>('files')
  const [late, setLate] = useState(false)
  const r = simulate(trigger, late, source)

  return (
    <VisualFrame id="job-trigger-timeline">
      {() => (
        <>
          <div className="controls">
            <Choice label="Trigger" options={TRIGGERS} value={trigger} onChange={setTrigger} />
            <Choice
              label="The batch arrives as"
              options={SOURCES}
              value={source}
              onChange={setSource}
            />
            <Toggle label="Batch is late today" pressed={late} onChange={setLate} />
          </div>
          <ol className="box__chips" aria-label="One day, in UTC">
            {r.events.map((e) => (
              <li
                key={`${e.time}-${e.text}`}
                className={`chip chip--wrap ${e.kind === 'arrival' ? 'cat-1' : e.kind === 'empty' ? 'chip--faded' : 'cat-2'}`}
              >
                {e.time} {e.text}
              </li>
            ))}
            {r.hiddenEmpty > 0 && (
              <li className="chip chip--wrap chip--faded">
                +{r.hiddenEmpty} more runs: nothing new
              </li>
            )}
          </ol>
          <p className="viz__note">{why(trigger, late, source)}.</p>
          <CodePanel label="Job trigger" lines={code(trigger)} current={focusLine(trigger)} />
          <div className="readouts">
            <Readout value={r.runs} label="runs in the day" />
            <Readout value={r.empty} label="runs with nothing new" />
            <Readout
              value={r.wait}
              label="batch waits"
              tone={r.verdict === 'good' ? 'good' : r.verdict === 'bad' ? 'bad' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
