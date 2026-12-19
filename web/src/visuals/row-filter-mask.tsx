import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  emailShown,
  newTableProtected,
  ROWS,
  visible,
  why,
  type Mechanism,
  type Viewer,
} from './models/row-filter-mask'

const VIEWERS = [
  { value: 'eu', label: 'EU analyst' },
  { value: 'us', label: 'US analyst' },
  { value: 'admin', label: 'Admin' },
] as const

const MECHANISMS = [
  { value: 'table', label: 'Per-table filter + mask' },
  { value: 'abac', label: 'ABAC policies' },
] as const

export default function RowFilterMask() {
  const [viewer, setViewer] = useState<Viewer>('eu')
  const [mech, setMech] = useState<Mechanism>('table')
  const rows = visible(viewer)
  const masked = viewer !== 'admin'
  const covered = newTableProtected(mech)

  return (
    <VisualFrame id="row-filter-mask">
      {() => (
        <>
          <div className="controls">
            <Choice label="Query as" options={VIEWERS} value={viewer} onChange={setViewer} />
            <Choice label="Set up with" options={MECHANISMS} value={mech} onChange={setMech} />
          </div>
          <ul className="box__chips" aria-label="Rows the query returns">
            {rows.map((r) => (
              <li key={r.id} className="chip chip--wrap cat-1">
                {r.id} · {r.region} · {emailShown(viewer, r)}
              </li>
            ))}
          </ul>
          <p className="viz__note">{why(viewer, mech)}.</p>
          <CodePanel label="SQL" lines={code(mech)} current={mech === 'table' ? 6 : 1} />
          <div className="readouts">
            <Readout value={`${rows.length} of ${ROWS.length}`} label="rows returned" />
            <Readout value={masked ? 'masked' : 'shown'} label="email column" />
            <Readout
              value={covered ? 'protected' : 'not protected'}
              label="a new tagged table"
              tone={covered ? 'good' : 'bad'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
