import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import {
  couponJoin,
  onExecutors,
  ORDERS,
  unionRows,
  type How,
  type Join,
  type Union,
} from './models/join-views'

/** Learn step 1: what happens to a row with no match. */
export function MatchOrNull() {
  const [how, setHow] = useState<Join>('inner')
  const rows = couponJoin(how)
  return (
    <VisualFrame id="match-or-null">
      {() => (
        <>
          <p className="viz__note">
            orders use the codes TET, OLD, NEW. coupons holds only TET and NEW.
          </p>
          <Choice
            label="how="
            options={[
              { value: 'inner', label: 'inner' },
              { value: 'left', label: 'left' },
            ]}
            value={how}
            onChange={setHow}
          />
          <CodePanel
            label="PySpark"
            lines={['orders.join(coupons,', `    on="coupon", how="${how}")`]}
          />
          <Rows head={['order_id', 'coupon', 'off']} rows={rows} />
          <Say>
            {rows.length} of {ORDERS.length} orders in the result.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the size of a cross join. */
export function CrossCount() {
  const [stores, setStores] = useState(3)
  const [days, setDays] = useState(7)
  return (
    <VisualFrame id="cross-count">
      {() => (
        <>
          <Slider label="stores" min={1} max={50} value={stores} onChange={setStores} />
          <Slider label="days" min={1} max={365} value={days} onChange={setDays} />
          <CodePanel label="PySpark" lines={['stores.crossJoin(days)']} />
          <Say>
            {stores} × {days} = <strong>{(stores * days).toLocaleString('en-US')} rows</strong>:
            each store with each day.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: which rows travel in each way of joining. */
export function WhatMoves() {
  const [how, setHow] = useState<How>('shuffle')
  return (
    <VisualFrame id="what-moves">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The join runs as"
            options={[
              { value: 'shuffle', label: 'shuffle join' },
              { value: 'broadcast', label: 'broadcast join' },
            ]}
            value={how}
            onChange={setHow}
          />
          <Scene still={reducedMotion}>
            {onExecutors(how).map((e, i) => (
              <Place key={i} name={`Executor ${i + 1}`} kind="process" stack>
                {e.orders.map((o) => (
                  <Token key={o} id={o}>
                    order {o}
                  </Token>
                ))}
                {e.countries.map((c) => (
                  <Token key={c} id={`${i}-${c}`} tone="cat-2">
                    countries: {c}
                  </Token>
                ))}
              </Place>
            ))}
          </Scene>
          <Say>
            {how === 'shuffle'
              ? 'Both tables are sent across the network so that equal countries meet.'
              : 'The small table is copied to both executors. The orders stay where they are.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: position against name. */
export function UnionColumns() {
  const [method, setMethod] = useState<Union>('union')
  const rows = unionRows(method)
  return (
    <VisualFrame id="union-columns">
      {() => (
        <>
          <p className="viz__note">
            jan has (id, qty, price) = (1, 2, 50). feb has (id, price, qty) = (2, 30, 4).
          </p>
          <Choice
            label="Stack them with"
            options={[
              { value: 'union', label: 'union' },
              { value: 'unionByName', label: 'unionByName' },
            ]}
            value={method}
            onChange={setMethod}
          />
          <CodePanel label="PySpark" lines={[`both = jan.${method}(feb)`]} />
          <Rows head={['id', 'qty', 'price']} rows={rows} />
          <Say>
            {method === 'union'
              ? 'No error, but 30 is now a quantity and 4 a price.'
              : 'feb’s values go to the columns with the same names.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
