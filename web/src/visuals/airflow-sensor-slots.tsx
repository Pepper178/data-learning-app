import { useState } from 'react'

import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { night, note, SLOTS, type Mode } from './models/airflow-sensor-slots'

const OPTIONS = [
  { value: 'poke', label: 'Poke' },
  { value: 'reschedule', label: 'Reschedule' },
  { value: 'deferrable', label: 'Deferrable' },
] as const

export default function AirflowSensorSlots() {
  const [mode, setMode] = useState<Mode>('poke')
  const n = night(mode)
  return (
    <VisualFrame id="airflow-sensor-slots">
      {() => (
        <>
          <div className="controls">
            <Choice label="Sensor mode" options={OPTIONS} value={mode} onChange={setMode} />
          </div>
          <ol className="box__chips" aria-label={`${SLOTS} worker slots`}>
            {Array.from({ length: SLOTS }, (_, i) => (
              <li key={i} className={`chip ${i < n.slotsHeld ? 'cat-3' : 'cat-4 chip--faded'}`}>
                {i < n.slotsHeld ? 'sensor' : 'free'}
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout value={String(n.slotsHeld)} label="slots held by sensors" />
            <Readout
              value={String(n.freeSlots)}
              label="slots free for other DAGs"
              tone={n.freeSlots < 10 ? 'bad' : 'good'}
            />
            <Readout value={n.taskStarts.toLocaleString('en-US')} label="task runs started" />
          </div>
          <p className="viz__note" aria-live="polite">
            {note(mode)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
