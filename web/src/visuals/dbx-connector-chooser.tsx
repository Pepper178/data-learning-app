import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, judge, SOURCES, type Method, type Source } from './models/dbx-connector-chooser'

const SOURCE_OPTIONS = [
  { value: 'salesforce', label: 'Salesforce' },
  { value: 'sqlserver', label: 'SQL Server database' },
  { value: 'files', label: 'Files in cloud storage' },
] as const

const METHODS = [
  { value: 'managed', label: 'Managed connector' },
  { value: 'autoloader', label: 'Auto Loader' },
  { value: 'copyinto', label: 'COPY INTO' },
  { value: 'jdbc', label: 'Spark JDBC read' },
] as const

export default function DbxConnectorChooser() {
  const [source, setSource] = useState<Source>('sqlserver')
  const [method, setMethod] = useState<Method>('jdbc')
  const [step, setStep] = useState(0)
  const r = judge(source, method)
  const at = Math.min(step, r.checks.length - 1)
  const done = at === r.checks.length - 1
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setStep(0)
    }
  const lines = code(method)

  return (
    <VisualFrame id="dbx-connector-chooser">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Source"
              options={SOURCE_OPTIONS}
              value={source}
              onChange={reset(setSource)}
            />
            <Choice label="Method" options={METHODS} value={method} onChange={reset(setMethod)} />
          </div>
          <p className="viz__note">{SOURCES[source]}</p>
          <StepPlayer
            captions={r.checks.map((c) => `${c.label}: ${c.ok ? 'yes' : 'no'}. ${c.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Checks so far">
            {r.checks.slice(0, at + 1).map((c) => (
              <li key={c.id} className={`chip chip--wrap ${c.ok ? 'cat-1' : 'cat-4'}`}>
                {c.label}: {c.ok ? 'yes' : 'no'}
              </li>
            ))}
          </ol>
          <CodePanel
            label={METHODS.find((m) => m.value === method)?.label ?? method}
            lines={lines}
            current={Math.min(at, lines.length - 1)}
          />
          <div className="readouts">
            <Readout
              value={done ? r.verdict : '…'}
              label="this method for this source"
              tone={
                done
                  ? r.verdict === 'good fit'
                    ? 'good'
                    : r.verdict === 'does not fit'
                      ? 'bad'
                      : 'neutral'
                  : 'neutral'
              }
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
