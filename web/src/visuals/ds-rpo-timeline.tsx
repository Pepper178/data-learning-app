import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { code, recover, type Failure, type Strategy } from './models/ds-rpo-timeline'

const STRATEGIES = [
  { value: 'dump', label: 'Nightly dump' },
  { value: 'wal', label: 'Dump + WAL archive' },
  { value: 'replica', label: 'WAL + sync replica' },
] as const
const FAILURES = [
  { value: 'disk', label: 'Disk lost' },
  { value: 'bad-migration', label: 'Bad migration' },
  { value: 'vm', label: 'VM lost' },
] as const

export default function DsRpoTimeline() {
  const [strategy, setStrategy] = useState<Strategy>('dump')
  const [failure, setFailure] = useState<Failure>('disk')
  const [offsite, setOffsite] = useState(false)
  const s = { strategy, failure, offsite }
  const r = recover(s)

  return (
    <VisualFrame id="ds-rpo-timeline">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Protection"
              options={STRATEGIES}
              value={strategy}
              onChange={setStrategy}
            />
            <Choice label="At 18:00" options={FAILURES} value={failure} onChange={setFailure} />
            <Toggle label="Copy backups off the VM" pressed={offsite} onChange={setOffsite} />
          </div>
          <p className="viz__note" aria-live="polite">
            {r.how}
          </p>
          <CodePanel label="Backups of platform-pg" lines={code(s)} current={r.lines} />
          <div className="readouts">
            <Readout value={r.lost} label="data lost (RPO)" tone={r.total ? 'bad' : 'neutral'} />
            <Readout
              value={r.downtime}
              label="back in service (RTO)"
              tone={r.total ? 'bad' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
