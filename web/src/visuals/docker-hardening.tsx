import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { attack, code } from './models/docker-hardening'

export default function DockerHardening() {
  const [nonRoot, setNonRoot] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const [capDrop, setCapDrop] = useState(false)
  const [noNewPrivs, setNoNewPrivs] = useState(false)
  const [dockerSock, setDockerSock] = useState(true)
  const [step, setStep] = useState(0)
  const settings = { nonRoot, readOnly, capDrop, noNewPrivs, dockerSock }
  const r = attack(settings)
  const at = Math.min(step, r.moves.length - 1)
  const done = at === r.moves.length - 1
  const worked = r.moves.filter((m) => m.worked).length
  const toggle = (set: (v: boolean) => void) => (v: boolean) => {
    set(v)
    setStep(0)
  }

  return (
    <VisualFrame id="docker-hardening">
      {() => (
        <>
          <div className="controls">
            <Toggle label="Non-root user" pressed={nonRoot} onChange={toggle(setNonRoot)} />
            <Toggle label="Read-only root" pressed={readOnly} onChange={toggle(setReadOnly)} />
            <Toggle label="Drop all capabilities" pressed={capDrop} onChange={toggle(setCapDrop)} />
            <Toggle
              label="No new privileges"
              pressed={noNewPrivs}
              onChange={toggle(setNoNewPrivs)}
            />
            <Toggle
              label="Docker socket mounted"
              pressed={dockerSock}
              onChange={toggle(setDockerSock)}
            />
          </div>
          <StepPlayer
            captions={r.moves.map((m) => `${m.text}: ${m.worked ? 'works' : 'blocked'}. ${m.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Attacker moves so far">
            {r.moves.slice(0, at + 1).map((m, i) => (
              <li key={i} className={`chip chip--wrap ${m.worked ? 'cat-4' : 'cat-1'}`}>
                {m.text}: {m.worked ? 'works' : 'blocked'}
              </li>
            ))}
          </ol>
          <CodePanel label="compose.yaml" lines={code(settings)} current={r.moves[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? `${worked} of 5` : '…'}
              label="moves that work"
              tone={done ? (worked === 0 ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? (r.hostTaken ? 'yes' : 'no') : '…'}
              label="host taken over"
              tone={done ? (r.hostTaken ? 'bad' : 'good') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
