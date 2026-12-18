import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { code, EVENTS, outcome, type Method } from './models/dedupe-window'

const METHODS = [
  { value: 'distinct', label: 'distinct()' },
  { value: 'dropDuplicates', label: 'dropDuplicates(["order_id"])' },
  { value: 'window', label: 'row_number() window' },
] as const

export default function DedupeWindow() {
  const [method, setMethod] = useState<Method>('distinct')
  const result = outcome(method)
  const lines = code(method)

  return (
    <VisualFrame id="dedupe-window">
      {() => (
        <>
          <div className="controls">
            <Choice label="Method" options={METHODS} value={method} onChange={setMethod} />
          </div>
          <ul className="box__chips" aria-label="Order events in">
            {EVENTS.map((e, i) => (
              <li key={i} className="chip chip--wrap chip--faded">
                {e.order} {e.at} {e.status}
              </li>
            ))}
          </ul>
          <p className="viz__note">{result.why}.</p>
          <ul className="box__chips" aria-label="Rows kept">
            {result.rows.map((e, i) => (
              <li
                key={i}
                className={`chip chip--wrap ${e.status.includes(' or ') ? 'cat-4' : 'cat-1'}`}
              >
                {e.order} {e.at} {e.status}
              </li>
            ))}
          </ul>
          <CodePanel label="Deduplicating events" lines={lines} current={lines.length - 1} />
          <div className="readouts">
            <Readout value={String(result.rows.length)} label="rows kept" />
            <Readout
              value={result.o1Status}
              label="status kept for o1"
              tone={method === 'window' ? 'good' : 'bad'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
