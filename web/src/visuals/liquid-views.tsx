import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  alterLines,
  DAYS,
  effective,
  skipping,
  type Order,
  type Setting,
} from './models/liquid-views'

/** Learn step 1: the same rows in two orders, and what min and max rule out. */
export function SkippingMinMax() {
  const [order, setOrder] = useState<Order>('arrived')
  const [day, setDay] = useState<string>('8')
  const files = skipping(order, Number(day))
  const read = files.filter((f) => f.read).length
  return (
    <VisualFrame id="skipping-minmax">
      {() => (
        <>
          <Choice
            label="Rows in the files"
            options={[
              { value: 'arrived', label: 'as they arrived' },
              { value: 'grouped', label: 'grouped by date' },
            ]}
            value={order}
            onChange={setOrder}
          />
          <Choice
            label="WHERE order_date = March …"
            options={DAYS.map((d) => ({ value: String(d), label: String(d) }))}
            value={day}
            onChange={setDay}
          />
          <Rows
            head={['File', 'min day', 'max day', 'Query']}
            rows={files.map((f) => [
              f.file,
              String(f.min),
              String(f.max),
              f.read ? '▶ read' : 'skipped',
            ])}
          />
          <Say>
            {read} of 3 files read.{' '}
            {order === 'arrived'
              ? 'Every range is wide, so no file can be ruled out.'
              : `Only one range holds March ${day}.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

const SETTINGS: readonly { value: Setting; label: string }[] = [
  { value: 'INHERIT', label: 'INHERIT' },
  { value: 'ENABLE', label: 'ENABLE' },
  { value: 'DISABLE', label: 'DISABLE' },
]

/** Learn step 3: which level decides, for one managed table. */
export function PredictiveUpkeep() {
  const [schema, setSchema] = useState<Setting>('INHERIT')
  const [table, setTable] = useState<Setting>('INHERIT')
  const { on, from } = effective(schema, table)
  return (
    <VisualFrame id="predictive-upkeep">
      {() => (
        <>
          <Choice
            label="Schema main.sales"
            options={SETTINGS}
            value={schema}
            onChange={setSchema}
          />
          <Choice
            label="Managed table orders"
            options={SETTINGS}
            value={table}
            onChange={setTable}
          />
          <CodePanel label="Databricks SQL" lines={alterLines(schema, table)} />
          <Rows
            head={['Operation', 'What it does', 'For orders']}
            rows={[
              ['OPTIMIZE', 'compacts and clusters files'],
              ['VACUUM', 'deletes unused files'],
              ['ANALYZE', 'collects statistics'],
            ].map((row) => [...row, on ? 'run when worth it' : 'not run'])}
          />
          <Say>
            {on ? 'On' : 'Off'} for this table: decided by {from}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
