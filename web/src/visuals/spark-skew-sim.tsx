import { useState } from 'react'

import { Legend, Readout, Slider, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'
import { formatSeconds, PARTITIONS, simulate, SPLIT_INTO } from './models/spark-skew-sim'

export default function SparkSkewSim() {
  const [hot, setHot] = useState(60)
  const [aqe, setAqe] = useState(false)
  const { tasks, stage, split } = simulate(hot / 100, aqe)
  const max = Math.max(...tasks.map((t) => t.share))
  const gapBefore = tasks.length - 1

  return (
    <VisualFrame id="spark-skew-sim">
      {({ narrow }) => (
        <>
          <div className="controls">
            <Slider
              label={narrow ? 'Rows on hottest key' : 'Rows on the hottest key'}
              min={1}
              max={90}
              value={hot}
              onChange={setHot}
              format={(v) => `${v}%`}
            />
            <Toggle label="AQE skew join" pressed={aqe} onChange={setAqe} />
          </div>

          <ol className="bars" aria-label={`Task durations, ${PARTITIONS} tasks (some hidden)`}>
            {tasks.map((t, i) => (
              <li key={t.name} className={`bar-row${i === gapBefore ? ' bar-row--after-gap' : ''}`}>
                <span className="bar-row__name">{t.name}</span>
                <span className="bar-row__track" aria-hidden="true">
                  <span
                    className={`bar-row__fill${t.hot ? ' is-hot' : ''}`}
                    style={{ width: `${((t.share / max) * 100).toFixed(1)}%` }}
                  />
                </span>
                <span className="bar-row__value">{formatSeconds(t.seconds)}</span>
              </li>
            ))}
          </ol>

          <div className="readouts">
            <Readout
              value={formatSeconds(stage)}
              label="stage time = slowest task"
              tone={tasks.some((t) => t.hot) ? 'bad' : 'good'}
            />
          </div>

          <p className="viz__note" aria-live="polite">
            {split
              ? `AQE split the skewed partition into ${SPLIT_INTO} tasks, so the stage takes ${formatSeconds(stage)}.`
              : aqe
                ? 'No partition is skewed enough for AQE to split.'
                : `Task 0 holds ${hot}% of the rows and sets the stage time.`}{' '}
            Times are an example model: proportional to the rows a task reads.
          </p>
          <Legend
            items={[
              { label: 'Task time', swatch: 'sw-em' },
              { label: 'Skewed task', swatch: 'sw-pk' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
