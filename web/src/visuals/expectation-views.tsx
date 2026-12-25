import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  addCheck,
  expectAll,
  holds,
  ORDERS,
  RULES,
  warnCounts,
  type Condition,
} from './models/expectation-views'

const show = (v: string | null) => v ?? 'NULL'

/** Learn step 1: a rule is one condition, tested on each row. */
export function RulePerRow() {
  const [rule, setRule] = useState<Condition>('currency IS NOT NULL')
  const broke = ORDERS.filter((o) => !holds(rule, o)).length
  return (
    <VisualFrame id="rule-per-row">
      {() => (
        <>
          <Choice
            label="Condition"
            options={[
              { value: 'currency IS NOT NULL', label: 'currency IS NOT NULL' },
              { value: 'amount < 1000', label: 'amount < 1000' },
            ]}
            value={rule}
            onChange={setRule}
          />
          <Rows
            head={['id', 'currency', 'amount', 'Rule']}
            rows={ORDERS.map((o) => [
              show(o.id),
              show(o.currency),
              String(o.amount),
              holds(rule, o) ? 'holds' : '✕ broken',
            ])}
          />
          <Say>
            {broke} of {ORDERS.length} rows break this rule. The clause after it says what happens
            to them.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: several rules from one dict. */
export function ExpectAll() {
  const [both, setBoth] = useState(false)
  const { kept, failed } = expectAll(both ? ['has_id', 'has_currency'] : ['has_id'])
  return (
    <VisualFrame id="expect-all">
      {() => (
        <>
          <Toggle label="Add has_currency to the dict" pressed={both} onChange={setBoth} />
          <CodePanel
            label="Python"
            lines={[
              'rules = {',
              '  "has_id": "id IS NOT NULL",',
              ...(both ? ['  "has_currency":', '    "currency IS NOT NULL",'] : []),
              '}',
              '@dp.expect_all_or_drop(rules)',
            ]}
          />
          <Rows
            head={['Rule', 'Rows that failed']}
            rows={failed.map((f) => [f.name, String(f.count)])}
          />
          <Say>
            {kept} of {ORDERS.length} rows are kept ({Object.keys(RULES).length - (both ? 0 : 1)}{' '}
            {both ? 'rules' : 'rule'} in the dict).
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a new constraint looks at the rows already there. */
export function ConstraintCheck() {
  const [dirty, setDirty] = useState(true)
  const totals = [120, dirty ? 0 : 75, 40]
  const { added, bad } = addCheck(totals)
  return (
    <VisualFrame id="constraint-check">
      {() => (
        <>
          <Toggle label="One old invoice has total 0" pressed={dirty} onChange={setDirty} />
          <CodePanel
            label="SQL"
            lines={[
              'ALTER TABLE main.gold.invoices',
              '  ADD CONSTRAINT positive_total',
              '  CHECK (total > 0);',
            ]}
          />
          <Rows head={['Old row', 'total']} rows={totals.map((t, i) => [`i${i + 1}`, String(t)])} />
          <Say>
            {added
              ? 'Every old row holds. The constraint is added.'
              : `✕ The command fails: ${bad.length} old row breaks the rule. No constraint is added.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a warn count that jumps points at the source. */
export function WarnTrend() {
  const [changed, setChanged] = useState(false)
  return (
    <VisualFrame id="warn-trend">
      {() => (
        <>
          <Toggle label="The source changes on Thursday" pressed={changed} onChange={setChanged} />
          <Rows
            head={['Day', 'Rows failing the warn rule']}
            rows={warnCounts(changed).map((d) => [d.day, String(d.failed)])}
          />
          <Say>
            {changed
              ? 'A jump from a few rows to hundreds: check what the source changed.'
              : 'A few rows each day, and no trend.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
