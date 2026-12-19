import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  changeKeys,
  code,
  FILES,
  filesRead,
  why,
  type Filter,
  type Layout,
} from './models/liquid-clustering'

const LAYOUTS = [
  { value: 'none', label: 'No layout' },
  { value: 'partition', label: 'Partitioned by date' },
  { value: 'cluster1', label: 'Clustered by customer' },
  { value: 'cluster2', label: 'Clustered by both' },
] as const

const FILTERS = [
  { value: 'date', label: 'WHERE order_date = …' },
  { value: 'customer', label: 'WHERE customer_id = …' },
] as const

export default function LiquidClustering() {
  const [layout, setLayout] = useState<Layout>('none')
  const [filter, setFilter] = useState<Filter>('customer')
  const n = filesRead(layout, filter)

  return (
    <VisualFrame id="liquid-clustering">
      {() => (
        <>
          <div className="controls">
            <Choice label="Table layout" options={LAYOUTS} value={layout} onChange={setLayout} />
            <Choice label="Query" options={FILTERS} value={filter} onChange={setFilter} />
          </div>
          <ul className="box__chips" aria-label={`${n} of ${FILES} files read`}>
            {Array.from({ length: FILES }, (_, i) => (
              <li key={i} className={`chip ${i < n ? 'cat-4' : 'chip--faded'}`}>
                f{i + 1}
                <span className="visually-hidden">{i < n ? ' read' : ' skipped'}</span>
              </li>
            ))}
          </ul>
          <p className="viz__note">{why(layout, filter)}. File counts are illustrative.</p>
          <CodePanel
            label="The table definition"
            lines={code(layout)}
            current={layout === 'none' ? 3 : 4}
          />
          <div className="readouts">
            <Readout value={`${n} of ${FILES}`} label="files read" tone={n <= 4 ? 'good' : 'bad'} />
            <Readout value={changeKeys(layout)} label="to change the key later" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
