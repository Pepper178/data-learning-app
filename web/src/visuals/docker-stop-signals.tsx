import { useState } from 'react'

import { ChoiceView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  CODES,
  ENDS,
  POLICIES,
  POLICY_NOTE,
  processes,
  restarts,
  script,
  signalOf,
  SPACES,
  stopWith,
  WORK_S,
  type Policy,
  type Space,
} from './models/docker-process-views'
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

// ---------- Small views for the Learn steps ----------

const SPACE_OPTIONS = (Object.keys(SPACES) as Space[]).map((value) => ({
  value,
  label: SPACES[value].ask,
}))

/** Learn step 1: the same question, asked on the host and in the container. */
export function DockerTwoViews() {
  const [space, setSpace] = useState<Space>('pid')
  const q = SPACES[space]
  const answers = (id: string, lines: readonly string[]) =>
    lines.map((line) => (
      <Token
        key={line}
        id={`${id}-${line}`}
        {...(line.endsWith('uvicorn') && { state: 'active', word: 'the api' })}
      >
        {line}
      </Token>
    ))
  return (
    <ChoiceView
      id="docker-two-views"
      controls={
        <Choice label="Ask both sides" options={SPACE_OPTIONS} value={space} onChange={setSpace} />
      }
      note={q.note}
    >
      <div className="boxes boxes--3">
        <Place name="The host answers" stack>
          {answers('host', q.host)}
        </Place>
        <Place name="Container api answers" kind="process" stack>
          {answers('container', q.container)}
        </Place>
      </div>
    </ChoiceView>
  )
}

/** Learn step 2: exec in a start script makes the app take the place of the shell. */
export function DockerEntrypointExec() {
  const [exec, setExec] = useState(false)
  return (
    <ChoiceView
      id="docker-entrypoint-exec"
      controls={<Toggle label="exec in the last line" pressed={exec} onChange={setExec} />}
      note={
        exec
          ? 'exec replaces the shell with the app and keeps the number. The app is PID 1 and gets the signals.'
          : 'The shell starts the app as a child and waits. It stays PID 1, gets the signals and keeps them to itself.'
      }
    >
      <CodePanel label="/start.sh, the ENTRYPOINT" lines={script(exec)} current={2} />
      <Place name="Processes in the container" kind="process" stack>
        {processes(exec).map((p) => (
          <Token
            key={p.name}
            id={p.name}
            rev={p.pid}
            {...(p.pid === 1 && { state: 'active', word: 'gets SIGTERM' })}
          >
            PID <strong>{p.pid}</strong> {p.name}
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}

/** Learn step 3: a handler helps only if the work fits into the grace period. */
export function DockerGracePeriod() {
  const [grace, setGrace] = useState(10)
  const r = stopWith(grace)
  return (
    <ChoiceView
      id="docker-grace-period"
      controls={
        <Slider
          label="stop_grace_period"
          min={5}
          max={40}
          step={5}
          value={grace}
          onChange={setGrace}
          format={(n) => `${n} s`}
        />
      }
      note={
        r.clean
          ? `The app is done after ${WORK_S} s and exits. Docker goes on at once${grace > WORK_S ? ` and does not wait for the rest of the ${grace} s` : ''}.`
          : `The app did everything right, but ${grace} s were not enough. Open requests are cut off.`
      }
    >
      <Place name={`Stopping an app that needs ${WORK_S} s to finish`} stack>
        <Token id="term" word="0 s">
          SIGTERM: the app takes no new requests
        </Token>
        <Token id="work" word={`0 to ${r.seconds} s`}>
          the app finishes open requests
        </Token>
        <Token
          id="end"
          rev={grace}
          {...(r.clean
            ? { state: 'active', word: `${r.seconds} s, exit code 0` }
            : { state: 'failed', word: `${r.seconds} s, exit code ${r.exitCode}` })}
        >
          {r.clean ? 'the app exits by itself' : 'SIGKILL: the process is gone at once'}
        </Token>
      </Place>
    </ChoiceView>
  )
}

const CODE_OPTIONS = Object.keys(CODES).map((value) => ({ value, label: value }))

/** Learn step 4: above 128, the code names a signal. */
export function DockerExitDecode() {
  const [value, setValue] = useState('139')
  const n = Number(value)
  const signal = signalOf(n)
  const c = CODES[value]
  return (
    <ChoiceView
      id="docker-exit-decode"
      controls={
        <Choice label="Exit code" options={CODE_OPTIONS} value={value} onChange={setValue} />
      }
      note={
        signal
          ? `${n} is above 128, so a signal ended the process.`
          : `${n} is not above 128, so no signal was involved.`
      }
    >
      <Place name="Reading the code" stack>
        <Token id="math" rev={value}>
          {signal ? (
            <>
              {n} − 128 = {n - 128}, which is <strong>{signal}</strong>
            </>
          ) : (
            <>
              {n} is <strong>not a signal</strong>
            </>
          )}
        </Token>
        <Token id="who" rev={value}>
          What ended it: {c?.who}
        </Token>
        <Token id="look" rev={value}>
          Where to look: {c?.look}
        </Token>
      </Place>
    </ChoiceView>
  )
}

const POLICY_OPTIONS = POLICIES.map((value) => ({ value, label: value }))

/** Learn step 5: the same three endings under four policies. */
export function DockerRestartPolicy() {
  const [policy, setPolicy] = useState<Policy>('no')
  return (
    <ChoiceView
      id="docker-restart-policy"
      controls={
        <Choice label="restart" options={POLICY_OPTIONS} value={policy} onChange={setPolicy} />
      }
      note={POLICY_NOTE[policy]}
    >
      <Place name="Does Docker start it again?" stack>
        {ENDS.map(({ end, text }) => {
          const yes = restarts(policy, end)
          return (
            <Token
              key={end}
              id={end}
              rev={String(yes)}
              {...(yes
                ? { state: 'active' as const, word: 'starts again' }
                : { state: 'stale' as const, word: 'stays down' })}
            >
              {text}
            </Token>
          )
        })}
      </Place>
    </ChoiceView>
  )
}
