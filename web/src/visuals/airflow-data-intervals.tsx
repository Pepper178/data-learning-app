import { useState } from 'react'

import { Choice } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, note, runs, type Timetable } from './models/airflow-data-intervals'

const OPTIONS = [
  { value: 'cron', label: 'Cron string' },
  { value: 'cron-interval', label: 'Cron + interval' },
  { value: 'data-interval', label: 'Data interval' },
] as const

export default function AirflowDataIntervals() {
  const [t, setT] = useState<Timetable>('cron')
  return (
    <VisualFrame id="airflow-data-intervals">
      {() => (
        <>
          <div className="controls">
            <Choice label="Timetable" options={OPTIONS} value={t} onChange={setT} />
          </div>
          <pre className="viz__code">
            <code>{CODE[t]}</code>
          </pre>
          <ol className="box__chips" aria-label="Runs">
            {runs(t).map((r) => (
              <li key={r.runsAt} className={`chip chip--wrap ${r.empty ? 'cat-3' : 'cat-4'}`}>
                Runs {r.runsAt}; loads {r.interval}
                {r.empty ? ' (empty)' : ''}
              </li>
            ))}
          </ol>
          <p className="viz__note" aria-live="polite">
            {note(t)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
