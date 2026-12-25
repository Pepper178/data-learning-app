import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  COLUMNS,
  filtered,
  NAME,
  nameParts,
  newColumns,
  ORDERS,
  perTag,
  TAGGED,
  tagRows,
  type Combine,
} from './models/reshape-views'

/** Learn step 1: the calls make a new DataFrame beside the old one. */
export function NewFrame() {
  const [add, setAdd] = useState(false)
  const [drop, setDrop] = useState(false)
  return (
    <VisualFrame id="new-frame">
      {() => (
        <>
          <Toggle label="withColumn amount_eur" pressed={add} onChange={setAdd} />
          <Toggle label="drop raw_json" pressed={drop} onChange={setDrop} />
          <CodePanel
            label="PySpark"
            lines={
              add || drop
                ? [
                    'slim = (orders',
                    ...(add
                      ? [
                          '  .withColumn("amount_eur",',
                          '    F.col("amount")',
                          '    * F.col("fx_rate"))',
                        ]
                      : []),
                    ...(drop ? ['  .drop("raw_json")'] : []),
                    ')',
                  ]
                : ['slim = orders']
            }
          />
          <Rows
            head={['DataFrame', 'columns']}
            rows={[
              ['orders', COLUMNS.join(', ')],
              ['slim', newColumns(add, drop).join(', ')],
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: split makes an array, getItem takes one place in it. */
export function SplitItem() {
  const [at, setAt] = useState('0')
  return (
    <VisualFrame id="split-item">
      {() => (
        <>
          <Choice
            label="getItem"
            options={nameParts.map((_, i) => ({ value: String(i), label: `(${i})` }))}
            value={at}
            onChange={setAt}
          />
          <CodePanel label="PySpark" lines={['F.split("full_name", " ")', `  .getItem(${at})`]} />
          <Rows
            head={['place', ...nameParts.map((_, i) => String(i))]}
            rows={[['part', ...nameParts]]}
          />
          <Say>
            From &quot;{NAME}&quot; this takes <strong>{nameParts[Number(at)]}</strong>. Places
            start at 0.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: two conditions, and or or. */
export function TwoConditions() {
  const [how, setHow] = useState<Combine>('&')
  const kept = filtered(how)
  return (
    <VisualFrame id="two-conditions">
      {() => (
        <>
          <Choice
            label="Combine with"
            options={[
              { value: '&', label: '& (and)' },
              { value: '|', label: '| (or)' },
            ]}
            value={how}
            onChange={setHow}
          />
          <CodePanel
            label="PySpark"
            lines={[
              'orders.filter(',
              '  (F.col("region") == "EU")',
              `  ${how} (F.col("amount") > 100))`,
            ]}
          />
          <Rows
            head={['id', 'region', 'amount', 'Result']}
            rows={ORDERS.map((o) => [
              o.id,
              o.region,
              String(o.amount),
              kept.includes(o) ? 'kept' : 'filtered',
            ])}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: after the explode, the elements can be grouped. */
export function GroupTags() {
  const [grouped, setGrouped] = useState(false)
  return (
    <VisualFrame id="group-tags">
      {() => (
        <>
          <p className="viz__note">{TAGGED.map((o) => `${o.id}: "${o.tags}"`).join(' · ')}</p>
          <Toggle label="Then groupBy tag and count" pressed={grouped} onChange={setGrouped} />
          {grouped ? (
            <Rows head={['tag', 'count']} rows={perTag().map((t) => [t.tag, String(t.count)])} />
          ) : (
            <Rows head={['order_id', 'tag']} rows={tagRows().map((r) => [r.id, r.tag])} />
          )}
          <Say>
            {TAGGED.length} orders became {tagRows().length} rows, one per tag
            {grouped ? ', now counted per tag' : ''}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
