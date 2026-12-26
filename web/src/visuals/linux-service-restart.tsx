import { useState } from 'react'

import { ChoiceView, MiniScene } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  BURST,
  CRON,
  ENDINGS,
  LOCK_CODE,
  lockJob,
  resultOf,
  service,
  UNIT_LINES,
  unitFile,
  type Cmd,
  type Ending,
  type Lines,
  type Policy,
  type Settings,
  type Tool,
  type UnitEvent,
} from './models/linux-service-restart'

const POLICIES = [
  { value: 'no', label: 'no' },
  { value: 'on-failure', label: 'on-failure' },
  { value: 'always', label: 'always' },
] as const
const END_OPTIONS = [
  { value: 'ok', label: 'exit 0' },
  { value: 'error', label: 'exit 1' },
  { value: 'term', label: 'SIGTERM' },
  { value: 'kill', label: 'SIGKILL' },
] as const
const WAITS = [
  { value: '0.1', label: '100ms' },
  { value: '5', label: '5 s' },
] as const

const LINE: Record<UnitEvent['type'], number> = { start: 1, end: 1, restart: 2, reset: 2, pass: 2 }

export default function LinuxServiceRestart() {
  const [s, setS] = useState<Settings>({ policy: 'on-failure', ending: 'error', wait: 0.1 })
  const set = (patch: Partial<Settings>) => setS({ ...s, ...patch })
  return (
    <VisualFrame id="linux-service-restart">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Restart="
              options={POLICIES}
              value={s.policy}
              onChange={(policy: Policy) => set({ policy })}
            />
            <Choice
              label="The loader"
              options={END_OPTIONS}
              value={s.ending}
              onChange={(ending: Ending) => set({ ending })}
            />
            <Choice
              label="RestartSec="
              options={WAITS}
              value={s.wait < 1 ? '0.1' : '5'}
              onChange={(w) => set({ wait: Number(w) })}
            />
          </div>
          <LinuxSim
            key={JSON.stringify(s)}
            machine={service(s)}
            still={reducedMotion}
            label="Do"
            actions={(u) => [
              { label: 'start', event: { type: 'start' } },
              { label: 'Loader ends', event: { type: 'end' } },
              { label: 'Wait', event: { type: 'restart' }, when: u.active === 'waiting' },
              { label: 'reset-failed', event: { type: 'reset' } },
              { label: 'Let 10 s pass', event: { type: 'pass' } },
            ]}
            facts={(u) => [
              { name: 'unit state', value: u.active === 'limit' ? 'failed' : u.active },
              {
                name: 'result',
                value: resultOf(s, u),
              },
              { name: 'clock', value: `${Math.round(u.now * 10) / 10} s` },
            ]}
            code={(_, event) => (
              <CodePanel
                label="etl.service"
                lines={unitFile(s)}
                current={event ? LINE[event.type] : []}
              />
            )}
          >
            {(u) => (
              <div className="boxes">
                <Place name="etl.service" kind="process" stack>
                  <Token
                    id="unit"
                    rev={u.active}
                    {...(u.active === 'running'
                      ? { state: 'active', word: 'running' }
                      : u.active === 'waiting'
                        ? { state: 'waiting', word: 'auto-restart' }
                        : u.active === 'inactive'
                          ? { state: 'stale', word: 'inactive' }
                          : { state: 'failed', word: 'failed' })}
                  >
                    load.sh ({ENDINGS[s.ending].text} after 1 s)
                  </Token>
                </Place>
                <Place name="Starts in this 10 s window" stack empty="none">
                  {Array.from({ length: u.inWindow }, (_, i) => (
                    <Token key={i} id={`s${i}`}>
                      start {i + 1} of {BURST}
                    </Token>
                  ))}
                  {u.active === 'limit' && u.inWindow > 0 && (
                    <Token id="refused" state="failed" word="refused">
                      start {BURST + 1}
                    </Token>
                  )}
                </Place>
              </div>
            )}
          </LinuxSim>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const LINE_OPTIONS = (Object.keys(UNIT_LINES) as Lines[]).map((value) => ({
  value,
  label: UNIT_LINES[value].label,
}))

/** Learn step 2: one line pulls a unit in, the other sets the order. */
export function LinuxUnitOrder() {
  const [lines, setLines] = useState<Lines>('after')
  const u = UNIT_LINES[lines]
  return (
    <ChoiceView
      id="linux-unit-order"
      controls={
        <Choice label="etl.service has" options={LINE_OPTIONS} value={lines} onChange={setLines} />
      }
      note={
        lines === 'none'
          ? 'etl starts alone. Postgres is not asked for.'
          : lines === 'after'
            ? 'After= sets an order but pulls nothing in: Postgres, not enabled here, stays off.'
            : 'Postgres is pulled in, and etl waits until its start has finished.'
      }
    >
      <CodePanel label="etl.service" lines={u.code} />
      <p className="viz__note">You run: systemctl start etl (Postgres is stopped).</p>
      <Place name="What starts, first on top" kind="process" stack>
        {u.pulled && <Token id="pg">postgresql</Token>}
        <Token id="etl" rev={lines} state="active" word="started">
          etl
        </Token>
      </Place>
    </ChoiceView>
  )
}

const CMD_OPTIONS = (Object.keys(CRON) as Cmd[]).map((value) => ({
  value,
  label: CRON[value].line,
}))

/** Learn step 4: the same line in your shell and from cron. */
export function LinuxCronEnv() {
  const [cmd, setCmd] = useState<Cmd>('percent')
  const c = CRON[cmd]
  return (
    <ChoiceView
      id="linux-cron-env"
      controls={<Choice label="The line" options={CMD_OPTIONS} value={cmd} onChange={setCmd} />}
      note={c.why}
    >
      <div className="boxes">
        <Place name="Your shell" kind="process" stack>
          <Token id="shell" rev={cmd} state="active" word="works">
            {c.shell}
          </Token>
        </Place>
        <Place name="cron" kind="process" stack>
          <Token id="cron" rev={cmd} state="failed" word="fails">
            {c.cron}
          </Token>
        </Place>
      </div>
    </ChoiceView>
  )
}

const TOOLS = [
  { value: 'touch', label: 'touch a file' },
  { value: 'flock', label: 'flock' },
] as const

/** Learn step 5: a killed job and the lock it leaves. */
export function LinuxFlock() {
  const [tool, setTool] = useState<Tool>('touch')
  return (
    <VisualFrame id="linux-flock">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Lock made with" options={TOOLS} value={tool} onChange={setTool} />
          </div>
          <CodePanel label="load job" lines={LOCK_CODE[tool]} />
          <MiniScene
            key={tool}
            still={reducedMotion}
            machine={lockJob(tool)}
            actions={() => [
              { label: 'Start job', event: 'run' as const },
              { label: 'kill -9', event: 'kill' as const },
            ]}
          >
            {(j) => (
              <div className="boxes">
                <Place name="Job" kind="process" stack empty="not running">
                  {j.running && (
                    <Token id="job" state="active" word="running">
                      load.sh
                    </Token>
                  )}
                </Place>
                <Place name="Disk and kernel" kind="store" stack empty="no lock file">
                  {j.file && (
                    <Token
                      id="lock"
                      rev={`${j.file}${j.running}`}
                      {...(j.running
                        ? { state: 'active', word: 'locked' }
                        : tool === 'touch' && j.file
                          ? { state: 'failed', word: 'stuck' }
                          : { word: 'free' })}
                    >
                      etl.lock
                    </Token>
                  )}
                </Place>
              </div>
            )}
          </MiniScene>
        </>
      )}
    </VisualFrame>
  )
}
