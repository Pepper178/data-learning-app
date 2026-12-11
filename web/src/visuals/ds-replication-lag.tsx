import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, simulate, type Event, type Mode, type ReadFrom } from './models/ds-replication-lag'

const MODES = [
  { value: 'async', label: 'Async' },
  { value: 'sync-on', label: 'Sync (on)' },
  { value: 'remote-apply', label: 'Sync (remote_apply)' },
] as const
const READS = [
  { value: 'primary', label: 'Primary' },
  { value: 'replica', label: 'Replica' },
] as const
const EVENTS = [
  { value: 'none', label: 'Nothing' },
  { value: 'replica-down', label: 'Replica down' },
  { value: 'primary-crash', label: 'Primary crashes' },
] as const

export default function DsReplicationLag() {
  const [mode, setMode] = useState<Mode>('async')
  const [readFrom, setReadFrom] = useState<ReadFrom>('replica')
  const [event, setEvent] = useState<Event>('none')
  const [step, setStep] = useState(0)
  const out = simulate({ mode, readFrom, event })
  const at = Math.min(step, out.steps.length - 1)
  const done = at === out.steps.length - 1
  const reset = () => setStep(0)

  return (
    <VisualFrame id="ds-replication-lag">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Commit mode"
              options={MODES}
              value={mode}
              onChange={(v) => {
                setMode(v)
                reset()
              }}
            />
            <Choice
              label="Read from"
              options={READS}
              value={readFrom}
              onChange={(v) => {
                setReadFrom(v)
                reset()
              }}
            />
            <Choice
              label="Event"
              options={EVENTS}
              value={event}
              onChange={(v) => {
                setEvent(v)
                reset()
              }}
            />
          </div>
          <StepPlayer captions={out.steps.map((s) => s.text)} step={at} onStep={setStep} />
          <CodePanel
            label="Postgres cluster and the app's write"
            lines={code(mode)}
            current={out.steps[at]?.lines ?? []}
          />
          <div className="readouts">
            <Readout
              value={out.commitMs === null ? 'waits' : `${out.commitMs} ms`}
              label="commit time"
              tone={out.commitMs === null ? 'bad' : 'neutral'}
            />
            <Readout
              value={done ? (out.read ?? 'no read') : '…'}
              label="order 1042 reads as"
              tone={done && out.read ? (out.read === 'paid' ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={out.lostOnFailover ? 'yes' : 'no'}
              label="update lost"
              tone={out.lostOnFailover ? 'bad' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
