import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  aggregates,
  AMOUNTS,
  ATTEMPTS,
  PAYMENTS,
  profile,
  rowNumbers,
  stays,
  type Copy,
  type Direction,
} from './models/dedupe-views'

/** Learn step 1: what counts as a duplicate. */
export function CopiesOrKeys() {
  const [method, setMethod] = useState<Copy>('distinct')
  const keep = stays(method)
  return (
    <VisualFrame id="copies-or-keys">
      {() => (
        <>
          <Choice
            label="Method"
            options={[
              { value: 'distinct', label: 'distinct()' },
              { value: 'dropDuplicates', label: 'dropDuplicates(["order_id"])' },
            ]}
            value={method}
            onChange={setMethod}
          />
          <Rows
            head={['order_id', 'status', 'Result']}
            rows={PAYMENTS.map((p, i) => [p.order, p.status, keep[i] ? 'kept' : '✕ removed'])}
          />
          <Say>
            {method === 'distinct'
              ? 'Only the row equal in every column goes. o7 still has two rows.'
              : 'One row per order_id. Here o7 kept new, but Spark does not promise which row stays.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the sort direction decides which row is number 1. */
export function NumberRows() {
  const [direction, setDirection] = useState<Direction>('ASC')
  const rn = rowNumbers(direction)
  return (
    <VisualFrame id="number-rows">
      {() => (
        <>
          <Choice
            label="ORDER BY login_at"
            options={[
              { value: 'ASC', label: 'ASC' },
              { value: 'DESC', label: 'DESC' },
            ]}
            value={direction}
            onChange={setDirection}
          />
          <CodePanel
            label="SQL on a table of logins"
            lines={[
              'SELECT * FROM logins',
              'QUALIFY row_number() OVER (',
              '  PARTITION BY user_id',
              `  ORDER BY login_at ${direction}) = 1;`,
            ]}
            current={3}
          />
          <Rows
            head={['user_id', 'login_at', 'rn', 'Result']}
            rows={ATTEMPTS.map((a, i) => [
              a.user,
              a.at,
              String(rn[i]),
              rn[i] === 1 ? 'kept' : 'filtered',
            ])}
          />
          <Say>
            rn starts again for each user. {direction === 'ASC' ? 'The first' : 'The last'} login of
            each is kept.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: which counts move when a customer orders again. */
export function CountKinds() {
  const [extra, setExtra] = useState(0)
  const a = aggregates(extra)
  return (
    <VisualFrame id="count-kinds">
      {() => (
        <>
          <Slider
            label="More orders from c1, 20 each"
            min={0}
            max={5}
            value={extra}
            onChange={setExtra}
          />
          <Rows
            head={['Aggregate', 'Value']}
            rows={[
              ['count("*")', String(a.count)],
              ['countDistinct("customer_id")', String(a.distinct)],
              ['mean("amount")', a.mean.toFixed(2)],
            ]}
          />
          <Say>
            Start: c1 ordered 20 and 30, c2 ordered 40. More orders raise the row count, not the
            number of customers. approx_count_distinct estimates that second number.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a profile shows a bad value that the row count hides. */
export function ProfileCheck() {
  const [cleaned, setCleaned] = useState(false)
  const p = profile(cleaned ? AMOUNTS.filter((a) => a > 0) : AMOUNTS)
  return (
    <VisualFrame id="profile-check">
      {() => (
        <>
          <Toggle label="Keep only amount > 0" pressed={cleaned} onChange={setCleaned} />
          <CodePanel
            label="PySpark"
            lines={[
              ...(cleaned ? ['orders = orders.filter("amount > 0")'] : []),
              'orders.select("amount").summary(',
              '  "count", "min", "25%", "max"',
              ').show()',
            ]}
          />
          <Rows
            head={['summary', 'amount']}
            rows={[
              ['count', String(p.count)],
              ['min', String(p.min)],
              ['25%', String(p.quarter)],
              ['max', String(p.max)],
            ]}
          />
          <Say>
            {p.min < 0
              ? 'A minimum below 0 says the cleaning needs work.'
              : 'The minimum is now above 0, and one row is gone from the count.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
