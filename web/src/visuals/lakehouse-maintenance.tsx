import { useState } from 'react'

import { Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { after } from './models/lakehouse-maintenance'

export default function LakehouseMaintenance() {
  const [weeks, setWeeks] = useState(8)
  const [compaction, setCompaction] = useState(false)
  const [expiry, setExpiry] = useState(false)
  const [orphans, setOrphans] = useState(false)
  const t = after(weeks, { compaction, expiry, orphans })
  return (
    <VisualFrame id="lakehouse-maintenance">
      {() => (
        <>
          <div className="controls">
            <Slider label="Weeks running" min={1} max={26} value={weeks} onChange={setWeeks} />
            <Toggle label="Daily compaction" pressed={compaction} onChange={setCompaction} />
            <Toggle label="Daily snapshot expiry (5 days)" pressed={expiry} onChange={setExpiry} />
            <Toggle label="Weekly orphan cleanup" pressed={orphans} onChange={setOrphans} />
          </div>
          <div className="readouts">
            <Readout
              value={t.dataFiles.toLocaleString('en-US')}
              label="data files"
              tone={t.dataFiles > 20_000 ? 'bad' : 'good'}
            />
            <Readout value={t.snapshots.toLocaleString('en-US')} label="snapshots" />
            <Readout value={`${t.storageGb} GB`} label="storage" />
            <Readout
              value={`${t.planSeconds} s`}
              label="query planning"
              tone={t.planSeconds > 5 ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            One commit a minute of 2 MB files. Compaction cuts files, expiry caps snapshots and
            frees replaced files, orphan cleanup removes leftovers of failed writes. Numbers are an
            example.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
