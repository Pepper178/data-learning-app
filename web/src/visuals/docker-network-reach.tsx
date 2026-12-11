import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, reach, type Net, type Publish } from './models/docker-network-reach'

const NETS = [
  { value: 'default', label: 'Default bridge' },
  { value: 'user', label: 'User-defined network' },
  { value: 'internal', label: 'Internal network' },
] as const
const PUBLISH = [
  { value: 'none', label: 'Not published' },
  { value: 'all', label: '5432:5432' },
  { value: 'loopback', label: '127.0.0.1:5432:5432' },
] as const

export default function DockerNetworkReach() {
  const [net, setNet] = useState<Net>('default')
  const [publish, setPublish] = useState<Publish>('all')
  const [step, setStep] = useState(0)
  const settings = { net, publish }
  const attempts = reach(settings)
  const at = Math.min(step, attempts.length - 1)
  const done = at === attempts.length - 1
  const reached = attempts.filter((a) => a.ok).length
  const reset = () => setStep(0)

  return (
    <VisualFrame id="docker-network-reach">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Postgres network"
              options={NETS}
              value={net}
              onChange={(v) => {
                setNet(v)
                reset()
              }}
            />
            <Choice
              label="Published port"
              options={PUBLISH}
              value={publish}
              onChange={(v) => {
                setPublish(v)
                reset()
              }}
            />
          </div>
          <StepPlayer
            captions={attempts.map(
              (a) => `${a.label} → ${a.target}: ${a.ok ? 'connects' : 'fails'}. ${a.why}.`,
            )}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Connection attempts so far">
            {attempts.slice(0, at + 1).map((a) => (
              <li key={a.caller} className={`chip chip--wrap ${a.ok ? 'cat-1' : 'cat-4'}`}>
                {a.label} → {a.target}: {a.ok ? 'connects' : 'fails'}
              </li>
            ))}
          </ol>
          <CodePanel
            label="compose.yaml"
            lines={code(settings)}
            current={attempts[at]?.line ?? 0}
          />
          <div className="readouts">
            <Readout value={done ? `${reached} of 5` : '…'} label="callers that connect" />
            <Readout
              value={done ? (attempts[3]?.ok ? 'yes' : 'no') : '…'}
              label="open to other machines"
              tone={done ? (attempts[3]?.ok ? 'bad' : 'good') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
