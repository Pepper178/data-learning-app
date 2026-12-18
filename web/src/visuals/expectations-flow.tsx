import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, ROWS, why, type Action } from './models/expectations-flow'

const ACTIONS = [
  { value: 'warn', label: 'warn (no clause)' },
  { value: 'drop', label: 'DROP ROW' },
  { value: 'fail', label: 'FAIL UPDATE' },
] as const

export default function ExpectationsFlow() {
  const [action, setAction] = useState<Action>('warn')
  const r = outcome(action)
  const written = action === 'fail' ? [] : action === 'drop' ? ROWS.filter((x) => x.ok) : ROWS

  return (
    <VisualFrame id="expectations-flow">
      {() => (
        <>
          <div className="controls">
            <Choice label="On violation" options={ACTIONS} value={action} onChange={setAction} />
          </div>
          <ul className="box__chips" aria-label="Incoming rows">
            {ROWS.map((x) => (
              <li key={x.id} className={`chip chip--wrap ${x.ok ? 'cat-1' : 'cat-4'}`}>
                {!x.ok && <span aria-hidden="true">✕ </span>}
                {x.id} · {x.amount ?? 'NULL'}
                {!x.ok && ' (fails check)'}
              </li>
            ))}
          </ul>
          <p className="viz__note">{why(action)}.</p>
          <ul className="box__chips" aria-label="Rows written to silver_payments">
            {written.length === 0 ? (
              <li className="chip chip--wrap chip--faded">nothing written</li>
            ) : (
              written.map((x) => (
                <li key={x.id} className={`chip chip--wrap ${x.ok ? 'cat-1' : 'cat-4'}`}>
                  {x.id} written
                </li>
              ))
            )}
          </ul>
          <CodePanel label="The expectation" lines={code(action)} current={4} />
          <div className="readouts">
            <Readout value={String(r.written)} label="rows written" />
            <Readout
              value={r.update}
              label="update"
              tone={r.update === 'failed' ? 'bad' : 'good'}
            />
            <Readout value={r.metric} label="data quality metric" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
