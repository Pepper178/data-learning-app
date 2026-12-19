import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { outcome, type Action, type Kind } from './models/managed-vs-external'

const KINDS = [
  { value: 'managed', label: 'Managed' },
  { value: 'external', label: 'External' },
] as const

const ACTIONS = [
  { value: 'drop', label: 'DROP TABLE' },
  { value: 'undrop', label: 'UNDROP within 7 days' },
  { value: 'convert', label: 'SET MANAGED' },
] as const

export default function ManagedVsExternal() {
  const [kind, setKind] = useState<Kind>('managed')
  const [action, setAction] = useState<Action>('drop')
  const o = outcome(kind, action)

  return (
    <VisualFrame id="managed-vs-external">
      {() => (
        <>
          <div className="controls">
            <Choice label="Table type" options={KINDS} value={kind} onChange={setKind} />
            <Choice label="Action" options={ACTIONS} value={action} onChange={setAction} />
          </div>
          <p className="viz__note">{o.note}.</p>
          <CodePanel label="SQL" lines={o.code} current={o.code.length - 1} />
          <div className="readouts">
            <Readout value={o.metadata} label="table in Unity Catalog" />
            <Readout
              value={o.files}
              label="data files"
              tone={o.files.startsWith('deleted') ? 'bad' : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
