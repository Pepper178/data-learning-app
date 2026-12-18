import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, judge, WORKLOADS, type Compute, type Workload } from './models/dbx-compute-chooser'

const WORKLOAD_OPTIONS = [
  { value: 'etl', label: 'Nightly PySpark job' },
  { value: 'adhoc', label: 'Analysts’ ad hoc SQL' },
  { value: 'rdd', label: 'Nightly job with RDD code' },
] as const

const COMPUTE = [
  { value: 'warehouse', label: 'Serverless SQL warehouse' },
  { value: 'serverless', label: 'Serverless notebooks and jobs' },
  { value: 'allpurpose', label: 'All-purpose (classic)' },
  { value: 'jobs', label: 'Jobs compute (classic)' },
] as const

export default function DbxComputeChooser() {
  const [workload, setWorkload] = useState<Workload>('etl')
  const [compute, setCompute] = useState<Compute>('allpurpose')
  const [step, setStep] = useState(0)
  const r = judge(workload, compute)
  const at = Math.min(step, r.checks.length - 1)
  const done = at === r.checks.length - 1
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setStep(0)
    }
  const computeLabel = COMPUTE.find((c) => c.value === compute)?.label ?? compute
  const codeLines = [
    ...code(workload),
    `${workload === 'adhoc' ? '--' : '#'} compute: ${computeLabel}`,
  ]
  // The code check marks the API line; the other checks are about the compute line.
  const apiLine = workload === 'rdd' ? 1 : 0
  const current = at === 0 ? apiLine : codeLines.length - 1

  return (
    <VisualFrame id="dbx-compute-chooser">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Workload"
              options={WORKLOAD_OPTIONS}
              value={workload}
              onChange={reset(setWorkload)}
            />
            <Choice
              label="Compute"
              options={COMPUTE}
              value={compute}
              onChange={reset(setCompute)}
            />
          </div>
          <p className="viz__note">{WORKLOADS[workload]}</p>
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
            label={workload === 'adhoc' ? 'An analyst’s query' : 'The job’s notebook'}
            lines={codeLines}
            current={current}
          />
          <div className="readouts">
            <Readout
              value={done ? r.verdict : '…'}
              label="this compute for this workload"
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
