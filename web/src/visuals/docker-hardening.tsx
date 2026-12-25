import { useState } from 'react'

import { ChoiceView, MachineView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import {
  allowed,
  apiRuns,
  APP_UID,
  dayOf,
  DAYS,
  EXPIRES,
  leaksPassword,
  ORDER,
  PASSING,
  READERS,
  REQUESTS,
  scanPasses,
  setuidRunsAs,
  type OrderEvent,
  type OrderState,
  type Passing,
  type SocketAccess,
} from './models/docker-compose-views'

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

// ---------- Small views for the Learn steps ----------

const MIGRATE_LOOK = {
  waiting: { state: 'waiting', word: 'waiting for postgres: healthy' },
  running: { state: 'active', word: 'running' },
  done: { word: 'exited with 0' },
  failed: { state: 'failed', word: 'exited with 1' },
} as const

/** Learn step 1: each service waits for a condition, not only for a start. */
export function DockerStartOrder() {
  return (
    <MachineView<OrderState, OrderEvent>
      id="docker-start-order"
      machine={ORDER}
      label="What happens next"
      actions={(s) => [
        { label: 'postgres gets healthy', event: { type: 'healthy' } },
        { label: 'api-migrate succeeds', event: { type: 'exit', code: 0 } },
        s.migrate === 'failed'
          ? { label: 'Fix it, up -d again', event: { type: 'retry' } }
          : { label: 'api-migrate fails', event: { type: 'exit', code: 1 } },
      ]}
    >
      {(s) => (
        <Place name="Services" stack>
          <Token
            id="postgres"
            rev={s.postgres}
            {...(s.postgres === 'healthy'
              ? { word: 'healthy' }
              : { state: 'active', word: 'running, not healthy yet' })}
          >
            <strong>postgres</strong>
          </Token>
          <Token id="migrate" rev={s.migrate} {...MIGRATE_LOOK[s.migrate]}>
            <strong>api-migrate</strong>
          </Token>
          <Token
            id="api"
            rev={String(apiRuns(s))}
            {...(apiRuns(s)
              ? { state: 'active', word: 'running' }
              : s.migrate === 'failed'
                ? { state: 'stale', word: 'not started' }
                : { state: 'waiting', word: 'waiting for api-migrate: exit 0' })}
          >
            <strong>api</strong>
          </Token>
        </Place>
      )}
    </MachineView>
  )
}

/** Learn step 2: what no-new-privileges takes away from a setuid program. */
export function DockerSetuid() {
  const [on, setOn] = useState(false)
  const uid = setuidRunsAs(on)
  return (
    <ChoiceView
      id="docker-setuid"
      controls={<Toggle label="no-new-privileges:true" pressed={on} onChange={setOn} />}
      note={
        on
          ? 'The kernel starts the program, but ignores the s in its mode. An error in it now gives an intruder nothing new.'
          : 'The s in the mode means: run as the owner of the file. Such a program checks who may use it, but one error in it is enough to become root.'
      }
    >
      <div className="boxes boxes--3">
        <Place name="The app" kind="process">
          <Token id="app">
            user <strong>{APP_UID}</strong>
          </Token>
        </Place>
        <Place name="File /usr/bin/su" kind="store">
          <Token id="file">-rwsr-xr-x, owner root</Token>
        </Place>
        <Place name="su, started by the app" kind="process">
          <Token
            id="su"
            rev={uid}
            {...(uid === 0
              ? { state: 'failed', word: 'root' }
              : { state: 'active', word: 'nothing gained' })}
          >
            user <strong>{uid}</strong>
          </Token>
        </Place>
      </div>
    </ChoiceView>
  )
}

const ACCESS = [
  { value: 'socket', label: 'docker.sock' },
  { value: 'proxy', label: 'Filtered proxy' },
] as const

/** Learn step 3: the same three requests, with and without a filter. */
export function DockerSocketProxy() {
  const [access, setAccess] = useState<SocketAccess>('socket')
  return (
    <ChoiceView
      id="docker-socket-proxy"
      controls={
        <Choice
          label="Traefik, a web router, finds services through"
          options={ACCESS}
          value={access}
          onChange={setAccess}
        />
      }
      note={
        access === 'socket'
          ? 'The socket has no roles: whoever can open it can do everything Docker can. The last request is the way to the host.'
          : 'The proxy holds the socket and passes on only requests that read. The host is safe, but reading still shows the environment of every container.'
      }
    >
      <Place name="Requests from Traefik" kind="process" stack>
        {REQUESTS.map((r) => {
          const ok = allowed(access, r.method)
          return (
            <Token
              key={r.path}
              id={r.path}
              rev={String(ok)}
              {...(!ok
                ? { state: 'stale' as const, word: '403 Forbidden' }
                : r.method === 'POST'
                  ? { state: 'failed' as const, word: 'done, as root' }
                  : { word: 'answered' })}
            >
              <strong>{r.method}</strong> {r.path}
              <br />
              {r.does}
            </Token>
          )
        })}
      </Place>
    </ChoiceView>
  )
}

const PASSING_OPTIONS = [
  { value: 'env', label: 'As a value' },
  { value: 'file', label: 'As a secret file' },
] as const

/** Learn step 4: the environment is copied to places nobody thinks of. */
export function DockerSecretFile() {
  const [passing, setPassing] = useState<Passing>('env')
  const leaks = leaksPassword(passing)
  return (
    <ChoiceView
      id="docker-secret-file"
      controls={
        <Choice
          label="The app gets its password"
          options={PASSING_OPTIONS}
          value={passing}
          onChange={setPassing}
        />
      }
      note={
        leaks
          ? 'The environment travels: every program the app starts gets a copy, and error tools like to print it.'
          : 'The environment has only a path. The app opens the file when it needs the password; a printed path does not give it away.'
      }
    >
      <CodePanel label="compose.yaml, service app" lines={PASSING[passing].yaml} />
      <Place name="Who else gets it" stack>
        {READERS.map((r) => (
          <Token
            key={r}
            id={r}
            rev={passing}
            {...(leaks
              ? { state: 'failed' as const, word: 'has the password' }
              : { word: 'has only a path' })}
          >
            {r}
            <code className="docker-line">{PASSING[passing].env}</code>
          </Token>
        ))}
      </Place>
    </ChoiceView>
  )
}

/** Learn step 5: an accepted finding comes back on its date. */
export function DockerScanGate() {
  const [day, setDay] = useState(3)
  const [exception, setException] = useState(true)
  const date = dayOf(day)
  const passes = scanPasses(date, exception)
  return (
    <ChoiceView
      id="docker-scan-gate"
      controls={
        <>
          <Slider
            label="Day of the scan"
            min={0}
            max={DAYS}
            value={day}
            onChange={setDay}
            format={dayOf}
          />
          <Toggle label="Exception written down" pressed={exception} onChange={setException} />
        </>
      }
      note={
        passes
          ? 'The finding is known and accepted for now, so the build goes on. The date makes sure that somebody looks again.'
          : exception
            ? 'The exception is over. The same image that passed before fails now, so the finding cannot be forgotten.'
            : 'A critical finding without an exception stops the build.'
      }
    >
      <CodePanel
        label=".trivyignore"
        lines={exception ? ['# no fixed release yet', `CVE-2026-0000 exp:${EXPIRES}`] : ['# empty']}
      />
      <Place name="Scan of the image" stack>
        <Token id="finding" word="CRITICAL">
          CVE-2026-0000
        </Token>
        <Token
          id="result"
          rev={String(passes)}
          {...(passes
            ? { state: 'active', word: 'exit code 0, build goes on' }
            : { state: 'failed', word: 'exit code 1, build stops' })}
        >
          trivy on {date}
        </Token>
      </Place>
    </ChoiceView>
  )
}
