import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimButton } from './kit/SimControls'
import { VisualFrame } from './kit/VisualFrame'

import {
  BRONZE,
  cast,
  history,
  silverRows,
  totals,
  VALUES,
  type NullRule,
} from './models/silver-views'

/** Learn step 1: change the rule, rebuild silver, bronze stays. */
export function RebuildSilver() {
  const [trim, setTrim] = useState(false)
  return (
    <VisualFrame id="rebuild-silver">
      {({ reducedMotion }) => (
        <>
          <Toggle label="Add the rule: trim city" pressed={trim} onChange={setTrim} />
          <Scene still={reducedMotion}>
            <Place name="bronze.orders, as it arrived" kind="store" stack>
              {BRONZE.map((r) => (
                <Token key={r.id} id={`b-${r.id}`}>
                  {r.id} · &quot;{r.amount}&quot; · &quot;{r.city}&quot;
                </Token>
              ))}
            </Place>
            <Place name="silver.orders, rebuilt from bronze" kind="store" stack>
              {silverRows(trim).map((r) => (
                <Token key={r.id} id={`s-${r.id}`} from={`b-${r.id}`} rev={String(trim)}>
                  {r.id} · {r.amount} · &quot;{r.city}&quot;
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>Bronze never changes, so silver can be written again from it at any time.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the two casts on the same strings. */
export function TryCast() {
  const [value, setValue] = useState<string>(VALUES[0])
  return (
    <VisualFrame id="try-cast">
      {() => (
        <>
          <Choice
            label="The bronze string"
            options={VALUES.map((v) => ({ value: v as string, label: `'${v}'` }))}
            value={value}
            onChange={setValue}
          />
          <Rows
            head={['Expression', 'Result']}
            rows={[
              ['CAST(amount AS DECIMAL(12,2))', cast(value, false)],
              ['try_cast(amount AS DECIMAL(12,2))', cast(value, true)],
            ]}
          />
          <Say>With ANSI mode on.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the rule for NULL changes the numbers downstream. */
export function NullRules() {
  const [rule, setRule] = useState<NullRule>('keep')
  const t = totals(rule)
  return (
    <VisualFrame id="null-rules">
      {() => (
        <>
          <p className="viz__note">amount in four rows: 30, NULL, 60, 90.</p>
          <Choice
            label="Rule for the NULL"
            options={[
              { value: 'keep', label: 'keep NULL' },
              { value: 'zero', label: 'coalesce(amount, 0)' },
              { value: 'drop', label: 'drop the row' },
            ]}
            value={rule}
            onChange={setRule}
          />
          <Rows
            head={['Aggregate', 'Result']}
            rows={[
              ['count(*)', String(t.rows)],
              ['count(amount)', String(t.counted)],
              ['sum(amount)', String(t.sum)],
              ['avg(amount)', String(t.avg)],
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: each rewrite adds a version and keeps the old ones. */
export function SilverVersions() {
  const [writes, setWrites] = useState(1)
  return (
    <VisualFrame id="silver-versions">
      {() => (
        <>
          <SimButton onClick={() => setWrites((n) => n + 1)} disabled={writes >= 4}>
            Run the nightly write again
          </SimButton>
          <CodePanel
            label="SQL"
            lines={['DESCRIBE HISTORY', '  main.silver.orders;']}
            current={1}
          />
          <Rows
            head={['version', 'operation']}
            rows={history(writes).map((v) => [String(v.version), v.operation])}
          />
          <Say>
            {writes === 1
              ? 'One write, one version.'
              : `${writes} versions: replacing the table kept the earlier ones.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
