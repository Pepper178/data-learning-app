import { useState } from 'react'

import { Readout, Slider } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { DAGS, fill, READY } from './models/airflow-pool-slots'

export default function AirflowPoolSlots() {
  const [pool, setPool] = useState(10)
  const [maxActiveTasks, setMaxActiveTasks] = useState(16)
  const [parallelism, setParallelism] = useState(32)
  const r = fill({ pool, maxActiveTasks, parallelism })
  return (
    <VisualFrame id="airflow-pool-slots">
      {() => (
        <>
          <div className="controls">
            <Slider label="Pool slots" min={1} max={40} value={pool} onChange={setPool} />
            <Slider
              label="max_active_tasks"
              min={1}
              max={16}
              value={maxActiveTasks}
              onChange={setMaxActiveTasks}
            />
            <Slider
              label="parallelism"
              min={4}
              max={64}
              value={parallelism}
              onChange={setParallelism}
            />
          </div>
          <div className="readouts">
            <Readout value={String(r.running)} label="running" />
            <Readout
              value={String(r.waiting)}
              label="waiting in scheduled"
              tone={r.waiting > 0 ? 'bad' : 'good'}
            />
            <Readout value={r.limit} label="limit that holds them" />
          </div>
          <p className="viz__note" aria-live="polite">
            {DAGS} DAGs with {READY} ready Postgres tasks each. Raising a limit helps only if it is
            the one that holds the tasks.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
