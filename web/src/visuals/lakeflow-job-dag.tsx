import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  counts,
  focusLine,
  repairSet,
  states,
  TASKS,
  why,
  type Scenario,
  type State,
} from './models/lakeflow-job-dag'

const SCENARIOS = [
  { value: 'ok', label: 'All goes well' },
  { value: 'ingest', label: 'ingest fails once' },
  { value: 'empty', label: 'No new rows' },
  { value: 'dash', label: 'Dashboard fails' },
] as const

function chipClass(st: State): string {
  if (st === 'failed' || st === 'upstream failed') return 'cat-4'
  if (st === 'excluded') return 'chip--faded'
  return 'cat-1'
}

export default function LakeflowJobDag() {
  const [scenario, setScenario] = useState<Scenario>('ok')
  const [retry, setRetry] = useState(false)
  const st = states(scenario, retry)
  const repair = repairSet(st)
  const c = counts(st)

  return (
    <VisualFrame id="lakeflow-job-dag">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="What happens"
              options={SCENARIOS}
              value={scenario}
              onChange={setScenario}
            />
            <Toggle label="Retry ingest once" pressed={retry} onChange={setRetry} />
          </div>
          <ol className="box__chips" aria-label="Tasks in run order">
            {TASKS.map((t) => (
              <li key={t.key} className={`chip chip--wrap ${chipClass(st[t.key] ?? 'succeeded')}`}>
                <strong>{t.key}</strong> · {t.kind}
                {t.deps.length > 0 && <> · after {t.deps.join(', ')}</>} → {st[t.key]}
              </li>
            ))}
          </ol>
          <p className="viz__note">{why(scenario, retry)}.</p>
          <p className="viz__note">
            A repair re-runs:{' '}
            {repair.length === 0 ? 'nothing, the run succeeded' : repair.join(', ')}.
          </p>
          <CodePanel
            label="Task settings (excerpts)"
            lines={code(retry)}
            current={focusLine(scenario)}
          />
          <div className="readouts">
            <Readout value={String(c.ran)} label="tasks that ran" />
            <Readout value={String(c.notRun)} label="tasks not run" />
            <Readout
              value={repair.length === 0 ? 'none' : `${repair.length} of ${TASKS.length}`}
              label="tasks a repair re-runs"
              tone={repair.length === 0 ? 'good' : 'bad'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
