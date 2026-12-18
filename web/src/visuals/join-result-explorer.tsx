import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  CUSTOMERS_TEXT,
  ORDERS_TEXT,
  outcome,
  type JoinType,
} from './models/join-result-explorer'

const TYPES = [
  { value: 'inner', label: 'inner' },
  { value: 'left', label: 'left' },
  { value: 'cross', label: 'cross' },
] as const

export default function JoinResultExplorer() {
  const [type, setType] = useState<JoinType>('inner')
  const [twoKeys, setTwoKeys] = useState(false)
  const [broadcast, setBroadcast] = useState(false)
  const settings = { type, twoKeys, broadcast }
  const result = outcome(settings)
  const lines = code(settings)

  return (
    <VisualFrame id="join-result-explorer">
      {() => (
        <>
          <div className="controls">
            <Choice label="Join type" options={TYPES} value={type} onChange={setType} />
            {type !== 'cross' && (
              <Toggle label="Also match on country" pressed={twoKeys} onChange={setTwoKeys} />
            )}
            <Toggle label="Broadcast customers" pressed={broadcast} onChange={setBroadcast} />
          </div>
          <p className="viz__note">
            {ORDERS_TEXT}
            <br />
            {CUSTOMERS_TEXT}
          </p>
          <ul className="box__chips" aria-label="Result rows">
            {result.rows.map((r) => (
              <li
                key={`${r.order}-${r.customer ?? 'none'}`}
                className={`chip chip--wrap ${r.customer === null ? 'cat-4' : 'cat-1'}`}
              >
                {r.order} + {r.customer ?? 'NULL'}
              </li>
            ))}
          </ul>
          <CodePanel label="The join in PySpark" lines={lines} current={0} />
          <div className="readouts">
            <Readout value={String(result.rows.length)} label="result rows" />
            <Readout value={String(result.unmatched)} label="orders with no match" />
          </div>
          <p className="viz__note">How Spark runs it: {result.plan}.</p>
        </>
      )}
    </VisualFrame>
  )
}
