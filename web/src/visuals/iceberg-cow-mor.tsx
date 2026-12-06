import { useState } from 'react'

import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { after, formatMb, type Mode } from './models/iceberg-cow-mor'

const OPTIONS = [
  { value: 'cow', label: 'Copy-on-write' },
  { value: 'mor', label: 'Merge-on-read' },
] as const

export default function IcebergCowMor() {
  const [mode, setMode] = useState<Mode>('cow')
  const [days, setDays] = useState(7)
  const [compact, setCompact] = useState(false)
  const d = after(mode, days, compact ? 7 : null)
  return (
    <VisualFrame id="iceberg-cow-mor">
      {() => (
        <>
          <div className="controls">
            <Choice label="Write mode" options={OPTIONS} value={mode} onChange={setMode} />
            <Slider
              label="Days of updates"
              min={0}
              max={30}
              value={days}
              onChange={setDays}
              format={(n) => `${n} days`}
            />
            <Toggle label="Weekly compaction" pressed={compact} onChange={setCompact} />
          </div>
          <div className="readouts">
            <Readout
              value={formatMb(d.writtenMb)}
              label="written per update"
              tone={d.writtenMb > 1_024 ? 'bad' : 'good'}
            />
            <Readout value={d.deleteFiles.toLocaleString('en-US')} label="delete files" />
            <Readout
              value={`${d.scanSeconds} s`}
              label="full scan"
              tone={d.scanSeconds > 300 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {mode === 'cow'
              ? 'Each update rewrites the 120 files that hold changed rows: 60 GB a day, but scans stay at 100 s.'
              : 'Each update writes a few MB of delete files. Scans slow down as they pile up, until compaction folds them in.'}{' '}
            Numbers are an example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
