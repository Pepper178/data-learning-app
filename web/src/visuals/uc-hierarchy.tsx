import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { LEVELS, PRINCIPALS, type Level, type Principal } from './models/uc-hierarchy'

const LEVEL_OPTIONS = [
  { value: 'metastore', label: 'Metastore' },
  { value: 'catalog', label: 'Catalog' },
  { value: 'schema', label: 'Schema' },
  { value: 'table', label: 'Table' },
  { value: 'volume', label: 'Volume' },
] as const

const PRINCIPAL_OPTIONS = [
  { value: 'user', label: 'User' },
  { value: 'group', label: 'Group' },
  { value: 'sp', label: 'Service principal' },
] as const

export default function UcHierarchy() {
  const [level, setLevel] = useState<Level>('table')
  const [principal, setPrincipal] = useState<Principal>('group')
  const l = LEVELS[level]
  const p = PRINCIPALS[principal]

  return (
    <VisualFrame id="uc-hierarchy">
      {() => (
        <>
          <div className="controls">
            <Choice label="Object" options={LEVEL_OPTIONS} value={level} onChange={setLevel} />
          </div>
          <ol className="box__chips" aria-label="Path from the metastore down">
            {l.path.map((x, i) => (
              <li
                key={x}
                className={`chip chip--wrap ${i === l.path.length - 1 ? 'cat-1' : 'cat-2'}`}
              >
                {i > 0 && <span aria-hidden="true">↳ </span>}
                {x}
              </li>
            ))}
          </ol>
          <CodePanel label="Creating it" lines={l.sql} current={0} />
          <div className="readouts">
            <Readout value={l.name} label="full name" />
            <Readout value={l.holds} label="holds" />
          </div>
          <div className="controls">
            <Choice
              label="Principal"
              options={PRINCIPAL_OPTIONS}
              value={principal}
              onChange={setPrincipal}
            />
          </div>
          <div className="readouts">
            <Readout value={p.example} label="example" />
            <Readout value={p.use} label="use it for" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
