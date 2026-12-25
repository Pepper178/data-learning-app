import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import {
  perTaskMb,
  sent,
  SHUFFLE_GB,
  SIDES,
  STAGES,
  type Symptom,
  type Threshold,
} from './models/tuning-views'

/** Learn step 1: the numbers to note before changing anything. */
export function ReadTheStage() {
  const [stage, setStage] = useState<Symptom>('skew')
  return (
    <VisualFrame id="read-the-stage">
      {() => (
        <>
          <Choice
            label="Slow stage"
            options={[
              { value: 'skew', label: 'job A' },
              { value: 'spill', label: 'job B' },
            ]}
            value={stage}
            onChange={setStage}
          />
          <Rows head={['Task metric', 'Median', 'Max']} rows={STAGES[stage].rows} />
          <Say>{STAGES[stage].says}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: data per task is shuffle size over partitions. */
export function TaskSize() {
  const [partitions, setPartitions] = useState(100)
  const mb = perTaskMb(partitions)
  return (
    <VisualFrame id="task-size">
      {() => (
        <>
          <Slider
            label="Shuffle partitions"
            min={100}
            max={2000}
            step={100}
            value={partitions}
            onChange={setPartitions}
          />
          <CodePanel
            label="PySpark"
            lines={['spark.conf.set(', '  "spark.sql.shuffle.partitions",', `  "${partitions}")`]}
          />
          <Say>
            {SHUFFLE_GB} GB ÷ {partitions} = <strong>about {mb} MB per task</strong>, if the keys
            are even.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: where the rows end up. */
export function DriverPull() {
  const [action, setAction] = useState<'collect' | 'write'>('write')
  const parts = ['part 1', 'part 2', 'part 3']
  const at = action === 'collect' ? 'driver' : 'table'
  return (
    <VisualFrame id="driver-pull">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Then the notebook runs"
            options={[
              { value: 'write', label: 'write.saveAsTable(…)' },
              { value: 'collect', label: 'collect()' },
            ]}
            value={action}
            onChange={setAction}
          />
          <Scene still={reducedMotion}>
            <Place name="Executors" kind="process" stack empty="rows sent on" />
            <Place name="Driver memory" kind="process" stack empty="only the plan">
              {at === 'driver' &&
                parts.map((p) => (
                  <Token key={p} id={p} state="active" word="held here">
                    {p}
                  </Token>
                ))}
            </Place>
            <Place name="Table in storage" kind="store" stack>
              {at === 'table' &&
                parts.map((p) => (
                  <Token key={p} id={p} state="new" word="written">
                    {p}
                  </Token>
                ))}
            </Place>
          </Scene>
          <Say>
            {action === 'collect'
              ? 'Every part travels to the one driver and must fit in its memory.'
              : 'Executors write their own parts. The driver holds none of the rows.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: which tables are under the threshold. */
export function UnderThreshold() {
  const [threshold, setThreshold] = useState<Threshold>('10MB')
  return (
    <VisualFrame id="under-threshold">
      {() => (
        <>
          <Choice
            label="autoBroadcastJoinThreshold"
            options={[
              { value: '-1', label: '-1' },
              { value: '10MB', label: '10 MB' },
              { value: '50MB', label: '50 MB' },
            ]}
            value={threshold}
            onChange={setThreshold}
          />
          <Rows
            head={['Join side', 'Size', 'Plan']}
            rows={SIDES.map((s) => [
              s.table,
              `${s.mb} MB`,
              sent(threshold, s.mb) ? 'broadcast' : 'shuffle',
            ])}
          />
          <Say>
            This is the choice made when the query is planned. With AQE on, Databricks can still
            switch a small side to broadcast while the query runs.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
