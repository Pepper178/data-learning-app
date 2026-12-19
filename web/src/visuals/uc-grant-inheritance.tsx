import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { access, type Grants } from './models/uc-grant-inheritance'

const GRANTS = [
  { value: 'select', label: 'SELECT on the table only' },
  { value: 'table', label: 'USE + SELECT on the table' },
  { value: 'schema', label: 'USE + SELECT on the schema' },
  { value: 'catalog', label: 'All on the catalog' },
] as const

const yes = (b: boolean) => (b ? 'can read' : 'no access')

export default function UcGrantInheritance() {
  const [grants, setGrants] = useState<Grants>('select')
  const [revoked, setRevoked] = useState(false)
  const a = access(grants, revoked)

  return (
    <VisualFrame id="uc-grant-inheritance">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Grants to analysts"
              options={GRANTS}
              value={grants}
              onChange={setGrants}
            />
            <Toggle label="Then REVOKE that SELECT" pressed={revoked} onChange={setRevoked} />
          </div>
          <ol className="box__chips" aria-label="The path to the table">
            <li className="chip chip--wrap cat-2">catalog main</li>
            <li className="chip chip--wrap cat-2">schema main.sales</li>
            <li className={`chip chip--wrap ${a.orders ? 'cat-1' : 'cat-4'}`}>
              table orders: {yes(a.orders)}
            </li>
            <li className={`chip chip--wrap ${a.newTable ? 'cat-1' : 'cat-4'}`}>
              new table refunds: {yes(a.newTable)}
            </li>
          </ol>
          <p className="viz__note">{a.why}.</p>
          <CodePanel label="SQL" lines={a.code} current={a.code.length - 1} />
          <div className="readouts">
            <Readout value={yes(a.orders)} label="orders" tone={a.orders ? 'good' : 'bad'} />
            <Readout
              value={yes(a.newTable)}
              label="a table created later"
              tone={a.newTable ? 'good' : 'bad'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
