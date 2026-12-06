import { useState } from 'react'

import { Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { formatGb, retain } from './models/iceberg-snapshot-expiry'

export default function IcebergSnapshotExpiry() {
  const [nights, setNights] = useState(30)
  const [expire, setExpire] = useState(false)
  const [keep, setKeep] = useState(5)
  const r = retain(nights, expire, keep)
  return (
    <VisualFrame id="iceberg-snapshot-expiry">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Nightly overwrites"
              min={1}
              max={180}
              value={nights}
              onChange={setNights}
            />
            <Toggle label="Expire snapshots daily" pressed={expire} onChange={setExpire} />
            <Slider
              label="Keep snapshots for"
              min={1}
              max={30}
              value={keep}
              onChange={setKeep}
              format={(d) => `${d} days`}
            />
          </div>
          <div className="readouts">
            <Readout value={String(r.snapshots)} label="snapshots kept" />
            <Readout
              value={formatGb(r.storageGb)}
              label="storage for a 200 GB table"
              tone={r.storageGb > 2_000 ? 'bad' : 'good'}
            />
            <Readout value={`${r.timeTravelDays} days`} label="time travel reaches back" />
          </div>
          <p className="viz__note" aria-live="polite">
            {expire
              ? `Expiry keeps ${r.snapshots} snapshot(s) and deletes the files only older snapshots used.`
              : 'Without expiry, every overwrite keeps its 200 GB for time travel, forever.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
