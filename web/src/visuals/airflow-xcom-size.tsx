import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  BYTES,
  CODE,
  formatBytes,
  note,
  RUNS_PER_DAY,
  type Return,
} from './models/airflow-xcom-size'

const OPTIONS = [
  { value: 'path', label: 'A path' },
  { value: 'count', label: 'A row count' },
  { value: 'ids', label: '300 ids' },
  { value: 'rows', label: 'The rows' },
] as const

export default function AirflowXcomSize() {
  const [r, setR] = useState<Return>('path')
  const big = BYTES[r] > 1e6
  return (
    <VisualFrame id="airflow-xcom-size">
      {() => (
        <>
          <div className="controls">
            <Choice label="Extract returns" options={OPTIONS} value={r} onChange={setR} />
          </div>
          <pre className="viz__code">
            <code>{CODE[r]}</code>
          </pre>
          <div className="readouts">
            <Readout
              value={formatBytes(BYTES[r])}
              label="XCom per run"
              tone={big ? 'bad' : 'good'}
            />
            <Readout
              value={formatBytes(BYTES[r] * RUNS_PER_DAY)}
              label="metadata DB per day"
              tone={big ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(r)} Sizes are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
