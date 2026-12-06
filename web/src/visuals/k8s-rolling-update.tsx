import { useState } from 'react'

import { Readout, Slider, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { REPLICAS, serving, steps } from './models/k8s-rolling-update'

export default function K8sRollingUpdate() {
  const [surge, setSurge] = useState(1)
  const [unavailable, setUnavailable] = useState(1)
  const [fail, setFail] = useState(false)
  const [step, setStep] = useState(0)
  const invalid = surge === 0 && unavailable === 0
  const all = invalid
    ? [{ old: REPLICAS, newReady: 0, newNotReady: 0 }]
    : steps(surge, unavailable, fail)
  const r = all[Math.min(step, all.length - 1)] ?? all[0]
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setStep(0)
    }
  const captions = all.map((x, i) =>
    i === 0
      ? invalid
        ? 'maxSurge 0 and maxUnavailable 0: the API rejects this, since no pod could ever be replaced.'
        : `Start: ${REPLICAS} old pods serve traffic.`
      : `${x.old} old, ${x.newReady} new ready, ${x.newNotReady} new not ready yet${
          i === all.length - 1 && x.old > 0
            ? ': the rollout has stalled, and old pods keep serving.'
            : '.'
        }`,
  )
  if (!r) return null
  return (
    <VisualFrame id="k8s-rolling-update">
      {() => (
        <>
          <div className="controls">
            <Slider label="maxSurge" min={0} max={2} value={surge} onChange={reset(setSurge)} />
            <Slider
              label="maxUnavailable"
              min={0}
              max={2}
              value={unavailable}
              onChange={reset(setUnavailable)}
            />
            <Toggle label="New version fails readiness" pressed={fail} onChange={reset(setFail)} />
          </div>
          <ol className="box__chips" aria-label="Pods">
            {Array.from({ length: r.old }, (_, i) => (
              <li key={`o${i}`} className="chip cat-1">
                old
              </li>
            ))}
            {Array.from({ length: r.newReady }, (_, i) => (
              <li key={`n${i}`} className="chip cat-4">
                new, ready
              </li>
            ))}
            {Array.from({ length: r.newNotReady }, (_, i) => (
              <li key={`w${i}`} className="chip cat-2 chip--faded">
                new, not ready
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout
              value={`${serving(r)} of ${REPLICAS}`}
              label="pods serving"
              tone={serving(r) < REPLICAS ? 'bad' : 'good'}
            />
          </div>
          <StepPlayer captions={captions} step={Math.min(step, all.length - 1)} onStep={setStep} />
        </>
      )}
    </VisualFrame>
  )
}
