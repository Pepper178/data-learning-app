import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  judge,
  NEEDS,
  OBJECTS,
  type GoldObject,
  type Need,
} from './models/gold-object-chooser'

const NEED_OPTIONS = [
  { value: 'dashboard', label: 'Busy dashboard' },
  { value: 'live', label: 'Live slice for analysts' },
  { value: 'feed', label: 'Hourly event feed' },
] as const

const OBJECT_OPTIONS = (Object.keys(OBJECTS) as GoldObject[]).map((value) => ({
  value,
  label: OBJECTS[value],
}))

export default function GoldObjectChooser() {
  const [need, setNeed] = useState<Need>('dashboard')
  const [object, setObject] = useState<GoldObject>('view')
  const r = judge(need, object)

  return (
    <VisualFrame id="gold-object-chooser">
      {() => (
        <>
          <div className="controls">
            <Choice label="Need" options={NEED_OPTIONS} value={need} onChange={setNeed} />
            <Choice
              label="Gold object"
              options={OBJECT_OPTIONS}
              value={object}
              onChange={setObject}
            />
          </div>
          <p className="viz__note">{NEEDS[need]}.</p>
          <CodePanel label={OBJECTS[object]} lines={code(object)} current={0} />
          <div className="readouts">
            <Readout
              value={r.verdict}
              label="this object for this need"
              tone={
                r.verdict === 'good fit' ? 'good' : r.verdict === 'does not fit' ? 'bad' : 'neutral'
              }
            />
          </div>
          <p className="viz__note">{r.why}.</p>
        </>
      )}
    </VisualFrame>
  )
}
