import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { build, code, type Change, type Order } from './models/docker-layer-cache'

const ORDERS = [
  { value: 'deps-first', label: 'Dependencies first' },
  { value: 'copy-all', label: 'Copy everything first' },
] as const
const CHANGES = [
  { value: 'code', label: 'A line of code' },
  { value: 'lockfile', label: 'uv.lock' },
  { value: 'readme', label: 'README.md' },
  { value: 'base', label: 'Base image tag' },
] as const

export default function DockerLayerCache() {
  const [order, setOrder] = useState<Order>('copy-all')
  const [change, setChange] = useState<Change>('code')
  const [step, setStep] = useState(0)
  const settings = { order, change }
  const r = build(settings)
  const at = Math.min(step, r.steps.length - 1)
  const done = at === r.steps.length - 1
  const current = r.steps[at]
  const reset = () => setStep(0)

  return (
    <VisualFrame id="docker-layer-cache">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Dockerfile"
              options={ORDERS}
              value={order}
              onChange={(v) => {
                setOrder(v)
                reset()
              }}
            />
            <Choice
              label="Since the last build you changed"
              options={CHANGES}
              value={change}
              onChange={(v) => {
                setChange(v)
                reset()
              }}
            />
          </div>
          <StepPlayer
            captions={r.steps.map(
              (s) => `${s.text}: ${s.cached ? 'CACHED' : `runs again, ${s.seconds} s`}`,
            )}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Build steps so far">
            {r.steps.slice(0, at + 1).map((s) => (
              <li key={s.line} className={`chip chip--wrap ${s.cached ? 'cat-1' : 'cat-4'}`}>
                {s.cached ? 'CACHED' : 'RUN'} {s.text}
              </li>
            ))}
          </ol>
          <CodePanel label="Dockerfile" lines={code(settings)} current={current?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? `${r.seconds} s` : '…'}
              label="rebuild time"
              tone={done ? (r.seconds > 10 ? 'bad' : 'good') : 'neutral'}
            />
            <Readout
              value={done ? (r.firstMiss ?? 'none, all cached') : '…'}
              label="first cache miss"
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
