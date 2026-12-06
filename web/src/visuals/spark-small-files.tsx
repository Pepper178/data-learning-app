import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, formatMb, note, write, type Layout } from './models/spark-small-files'

const OPTIONS = [
  { value: 'as-is', label: 'As is' },
  { value: 'by-date', label: 'Repartition by date' },
  { value: 'by-date-capped', label: '+ maxRecordsPerFile' },
] as const

export default function SparkSmallFiles() {
  const [layout, setLayout] = useState<Layout>('as-is')
  const w = write(layout)

  return (
    <VisualFrame id="spark-small-files">
      {() => (
        <>
          <div className="controls">
            <Choice label="Write" options={OPTIONS} value={layout} onChange={setLayout} />
          </div>
          <pre className="viz__code">
            <code>{CODE[layout]}</code>
          </pre>
          <div className="readouts">
            <Readout value={w.writeTasks.toLocaleString('en-US')} label="tasks writing" />
            <Readout
              value={w.files.toLocaleString('en-US')}
              label="files written"
              tone={w.files > 1_000 ? 'bad' : 'good'}
            />
            <Readout
              value={formatMb(w.mbPerFile)}
              label="average file"
              tone={w.mbPerFile < 64 || w.mbPerFile > 2_048 ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(layout)} Sizes are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
