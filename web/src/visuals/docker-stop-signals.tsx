import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { app, compose, dockerfile, stop, type Form } from './models/docker-stop-signals'

const FORMS = [
  { value: 'exec', label: 'Exec form' },
  { value: 'shell', label: 'Shell form' },
  { value: 'shell-exec', label: 'Shell form with exec' },
] as const

export default function DockerStopSignals() {
  const [form, setForm] = useState<Form>('shell')
  const [handler, setHandler] = useState(true)
  const [init, setInit] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { form, handler, init }
  const r = stop(settings)
  const at = Math.min(step, r.events.length - 1)
  const done = at === r.events.length - 1
  const cur = r.events[at]
  const lineIn = (file: string) => (cur?.file === file ? cur.line : [])
  const reset = () => setStep(0)

  return (
    <VisualFrame id="docker-stop-signals">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="CMD written in"
              options={FORMS}
              value={form}
              onChange={(v) => {
                setForm(v)
                reset()
              }}
            />
            <Toggle
              label="App handles SIGTERM"
              pressed={handler}
              onChange={(v) => {
                setHandler(v)
                reset()
              }}
            />
            <Toggle
              label="init: true (tini)"
              pressed={init}
              onChange={(v) => {
                setInit(v)
                reset()
              }}
            />
          </div>
          <StepPlayer captions={r.events.map((e) => e.text)} step={at} onStep={setStep} />
          <ol className="box__chips" aria-label="What happened so far">
            {r.events.slice(0, at + 1).map((e, i) => (
              <li key={i} className={`chip chip--wrap ${e.ok ? 'cat-1' : 'cat-4'}`}>
                {e.text}
              </li>
            ))}
          </ol>
          <CodePanel
            label="Dockerfile"
            lines={dockerfile(settings)}
            current={lineIn('dockerfile')}
          />
          <CodePanel label="compose.yaml" lines={compose(settings)} current={lineIn('compose')} />
          <CodePanel label="app.py" lines={app(settings)} current={lineIn('app')} />
          <div className="readouts">
            <Readout
              value={done ? `${r.seconds} s` : '…'}
              label="time to stop"
              tone={done ? (r.seconds > 1 ? 'bad' : 'good') : 'neutral'}
            />
            <Readout value={done ? String(r.exitCode) : '…'} label="exit code" />
            <Readout
              value={done ? (r.cleanup ? 'yes' : 'no') : '…'}
              label="clean-up ran"
              tone={done ? (r.cleanup ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
