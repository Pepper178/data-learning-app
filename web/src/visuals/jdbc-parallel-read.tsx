import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { code, outcome, parts, TOTAL, type Bounds } from './models/jdbc-parallel-read'

const COUNTS = [
  { value: '4', label: '4' },
  { value: '8', label: '8' },
] as const

const BOUNDS = [
  { value: 'match', label: 'upperBound 1,000,000' },
  { value: 'narrow', label: 'upperBound 100,000' },
] as const

const pct = (x: number) => `${Math.round(x * 100)}%`

export default function JdbcParallelRead() {
  const [partitioned, setPartitioned] = useState(false)
  const [n, setN] = useState<'4' | '8'>('4')
  const [bounds, setBounds] = useState<Bounds>('match')
  const settings = { partitioned, numPartitions: Number(n), bounds }
  const list = parts(settings)
  const result = outcome(settings)
  const lines = code(settings)

  return (
    <VisualFrame id="jdbc-parallel-read">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Partition on order_id" pressed={partitioned} onChange={setPartitioned} />
            {partitioned && (
              <>
                <Choice label="numPartitions" options={COUNTS} value={n} onChange={setN} />
                <Choice label="Bounds" options={BOUNDS} value={bounds} onChange={setBounds} />
              </>
            )}
          </div>
          <p className="viz__note">sales.orders has order_id 1 to 1,000,000.</p>
          <ol className="box__chips" aria-label="Queries Spark sends">
            {list.map((p, i) => (
              <li
                key={p.where}
                className={`chip chip--wrap ${p.rows / result.rows > 0.5 && list.length > 1 ? 'cat-4' : 'cat-1'}`}
              >
                Query {i + 1}: {p.where} · {p.rows.toLocaleString('en-US')} rows
              </li>
            ))}
          </ol>
          <CodePanel label="Reading over JDBC" lines={lines} current={lines.length - 2} />
          <div className="readouts">
            <Readout value={String(result.connections)} label="parallel connections" />
            <Readout
              value={pct(result.rows / TOTAL)}
              label={`of the ${TOTAL.toLocaleString('en-US')} rows read`}
            />
            <Readout
              value={pct(result.biggest)}
              label="rows in the biggest query"
              tone={result.connections > 1 ? (result.biggest > 0.5 ? 'bad' : 'good') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
