import { useState } from 'react'

import { Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  formatCount,
  formatSize,
  horizonState,
  MAX_HOURS,
  note,
  UPDATES_PER_HOUR,
} from './models/pg-vacuum-horizon'

export default function PgVacuumHorizon() {
  const [hours, setHours] = useState(3)
  const [blocked, setBlocked] = useState(false)
  const s = horizonState(hours, blocked)

  return (
    <VisualFrame id="pg-vacuum-horizon">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Hours of updates"
              min={0}
              max={MAX_HOURS}
              value={hours}
              onChange={setHours}
              format={(v) => `${v} h`}
            />
            <Toggle label="Idle transaction open" pressed={blocked} onChange={setBlocked} />
          </div>

          <ol className="bars" aria-label={`Dead tuples per hour, ${hours} hours`}>
            {s.hours.map((h) => (
              <li key={h.hour} className="bar-row">
                <span className="bar-row__name">Hour {h.hour}</span>
                <span className="bar-row__track" aria-hidden="true">
                  <span
                    className={`bar-row__fill${h.removed ? '' : ' is-hot'}`}
                    style={{ width: '100%' }}
                  />
                </span>
                <span className="bar-row__value">
                  {formatCount(UPDATES_PER_HOUR)} {h.removed ? 'removed' : 'kept'}
                </span>
              </li>
            ))}
          </ol>

          <div className="readouts">
            <Readout
              value={formatCount(s.kept)}
              label="dead tuples vacuum must keep"
              tone={s.kept > 0 ? 'bad' : 'good'}
            />
            <Readout value={formatSize(s.tableBytes)} label="table size" />
            <Readout
              value={blocked ? 'hour 0' : 'now'}
              label="xmin horizon"
              tone={blocked ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note">{note(hours, blocked)}</p>
        </>
      )}
    </VisualFrame>
  )
}
