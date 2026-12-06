import { useState } from 'react'

import { Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { DAYS, FILES_PER_DAY, filesOpened, note } from './models/iceberg-pruning'

export default function IcebergPruning() {
  const [partitioned, setPartitioned] = useState(true)
  const [sorted, setSorted] = useState(false)
  const n = filesOpened(partitioned, sorted)
  return (
    <VisualFrame id="iceberg-pruning">
      {() => (
        <>
          <div className="controls">
            <Toggle
              label="Partition by days(event_time)"
              pressed={partitioned}
              onChange={setPartitioned}
            />
            <Toggle label="Write ordered by user_id" pressed={sorted} onChange={setSorted} />
          </div>
          <pre className="viz__code">
            <code>
              {
                "SELECT * FROM clickstream WHERE event_time >= '2026-12-05' AND event_time < '2026-12-06' AND user_id = 42"
              }
            </code>
          </pre>
          <div className="readouts">
            <Readout
              value={(DAYS * FILES_PER_DAY).toLocaleString('en-US')}
              label="files in table"
            />
            <Readout
              value={n.toLocaleString('en-US')}
              label="files opened"
              tone={n <= 30 ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(partitioned, sorted)} Counts are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
