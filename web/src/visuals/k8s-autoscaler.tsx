import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { admit, AUTOSCALER, desired, MAX, MIN, TARGET, usage } from './models/k8s-capacity'
import { PredictOnce } from './predict-once'

const clock = (s: number) => `${Math.floor(s / 60)} min ${s % 60} s`

export default function K8sAutoscaler() {
  const sim = useSim(AUTOSCALER)
  const { s } = sim.state
  const use = usage(s)
  return (
    <VisualFrame id="k8s-autoscaler">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <div className="readouts">
            <Readout value={`${s.load}m`} label="CPU load in all" />
            <Readout
              value={`${use}%`}
              label={`of the requests, target ${TARGET}%`}
              tone={use > TARGET * 1.1 ? 'bad' : 'good'}
            />
            <Readout value={clock(s.time)} label="since the start" />
          </div>
          <Scene still={reducedMotion}>
            <Place name={`Pods of orders-api: ${s.pods}`}>
              {Array.from({ length: s.pods }, (_, i) => (
                <Token key={i} id={`pod-${i}`} state="active" word={`${use}%`}>
                  pod {i + 1}
                </Token>
              ))}
            </Place>
          </Scene>
          <SimActions
            sim={sim}
            label="Load"
            actions={[100, 170, 420, 1200].map((load) => ({
              label: `${load}m`,
              event: { type: 'load', load } as const,
            }))}
          />
          <SimActions
            sim={sim}
            label="Autoscaler"
            actions={[
              { label: 'Next round (15 s)', event: { type: 'round' } },
              { label: 'Wait 5 minutes', event: { type: 'wait' } },
            ]}
          />
          <CodePanel
            label="kubectl get hpa"
            lines={[
              'TARGETS        MIN  MAX  REPLICAS',
              `cpu: ${use}%/${TARGET}%`.padEnd(15) +
                String(MIN).padEnd(5) +
                String(MAX).padEnd(5) +
                s.pods,
            ]}
            current={1}
          />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <p className="viz__note">
            Every pod requests 100m CPU. New pods share the load at once here; real ones need time
            to start.
          </p>
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the formula. */
export function K8sHpaFormula() {
  const [pods, setPods] = useState(6)
  const [use, setUse] = useState(75)
  const quiet = Math.abs(use / TARGET - 1) <= 0.1
  return (
    <VisualFrame id="k8s-hpa-formula">
      {({ reducedMotion }) => (
        <>
          <Slider label="Pods now" min={1} max={10} value={pods} onChange={setPods} />
          <Slider
            label="Average CPU use"
            min={10}
            max={150}
            step={5}
            value={use}
            onChange={setUse}
            format={(v) => `${v}%`}
          />
          <CodePanel
            label={`Target ${TARGET}%`}
            lines={[`ceil(${pods} × ${use} / ${TARGET})`, `= ${Math.ceil((pods * use) / TARGET)}`]}
            current={1}
          />
          <Scene still={reducedMotion}>
            <Place name="The autoscaler asks for">
              <Token
                id="want"
                rev={desired(pods, use)}
                {...(quiet
                  ? { word: 'no change' }
                  : { state: 'active' as const, word: 'new number' })}
              >
                <strong>{desired(pods, use)}</strong> {desired(pods, use) === 1 ? 'pod' : 'pods'}
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {quiet
              ? `${use}% is within 10% of the target, so the autoscaler leaves the number alone.`
              : use > TARGET
                ? 'Use is above the target. More pods bring the average down.'
                : 'Use is below the target. Fewer pods are enough, never less than the minimum.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: defaults first, then the quota. */
export function K8sQuotaAdmission() {
  const [request, setRequest] = useState(false)
  const [limitRange, setLimitRange] = useState(false)
  const { value, accepted, note } = admit({ request, limitRange })
  return (
    <VisualFrame id="k8s-quota-admission">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="The pod has a CPU request" pressed={request} onChange={setRequest} />
            <Toggle
              label="The namespace has a LimitRange"
              pressed={limitRange}
              onChange={setLimitRange}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Admission of a new pod" kind="process" stack>
              <Token
                id="defaults"
                rev={value ?? 'none'}
                {...(value
                  ? { state: 'active' as const, word: value }
                  : { state: 'waiting' as const, word: 'none' })}
              >
                1. CPU request
              </Token>
              <Token
                id="quota"
                rev={String(accepted)}
                {...(accepted
                  ? { state: 'active' as const, word: 'counted' }
                  : { state: 'failed' as const, word: 'refused' })}
              >
                2. ResourceQuota on requests.cpu
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
