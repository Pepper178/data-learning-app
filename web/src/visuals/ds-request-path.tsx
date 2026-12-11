import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { REQUESTS, walk, working, type RequestKind, type Service } from './models/ds-request-path'

const KINDS = [
  { value: 'airflow-ui', label: 'Airflow UI' },
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'dbt-run', label: 'Nightly dbt' },
] as const

const STOPS = [
  { value: 'none', label: 'None' },
  { value: 'postgres', label: 'postgres' },
  { value: 'starrocks', label: 'starrocks' },
  { value: 'polaris', label: 'polaris' },
  { value: 'silo', label: 'silo' },
] as const

export default function DsRequestPath() {
  const [kind, setKind] = useState<RequestKind>('dashboard')
  const [stop, setStop] = useState<Service | 'none'>('none')
  const [step, setStep] = useState(0)
  const stopped = stop === 'none' ? null : stop
  const req = REQUESTS[kind]
  const result = walk(kind, stopped)
  const shown = result.hops.slice(0, step + 1)
  const captions = req.hops.map((h, i) => {
    const r = result.hops[i]
    if (!r) return `Not reached: the request already failed.`
    return r.ok
      ? `${h.from} → ${h.to} over ${h.via}.`
      : `${h.from} → ${h.to} fails: ${h.needs} is stopped, so the request errors here.`
  })
  const current = result.hops[step]?.hop.line
  const alive = working(stopped)

  return (
    <VisualFrame id="ds-request-path">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Request"
              options={KINDS}
              value={kind}
              onChange={(v) => {
                setKind(v)
                setStep(0)
              }}
            />
            <Choice
              label="Stopped service"
              options={STOPS}
              value={stop}
              onChange={(v) => {
                setStop(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer captions={captions} step={step} onStep={setStep} />
          <ol className="box__chips" aria-label={`Hops of: ${req.label}`}>
            {shown.map(({ hop, ok }, i) => (
              <li key={i} className={`chip chip--wrap ${ok ? 'cat-1' : 'cat-4'}`}>
                {hop.from} → {hop.to} ({hop.via}) {ok ? '' : '✕ stopped'}
              </li>
            ))}
          </ol>
          <CodePanel
            label={req.codeLabel}
            lines={req.code}
            {...(current !== undefined ? { current } : {})}
          />
          <div className="readouts">
            <Readout
              value={result.failedAt === null ? 'works' : `fails at hop ${result.failedAt + 1}`}
              label={req.label.toLowerCase()}
              tone={result.failedAt === null ? 'good' : 'bad'}
            />
            <Readout value={`${alive.length} of 3`} label="requests still working" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
