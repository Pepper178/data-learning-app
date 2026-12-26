import { useState } from 'react'

import { ChoiceView, MachineView } from './docker-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import { LinuxSim } from './linux-parts'
import {
  LIFE,
  lifecycle,
  signals,
  STATES,
  type ProcEvent,
  type StateLetter,
} from './models/linux-process-signals'

const CODE = [
  '# load.py, in state D',
  '# the disk answers',
  'kill -TERM 4211',
  'kill -KILL 4211',
  'wait    # in run.sh',
  'kill 4200    # run.sh',
]
const LINE: Record<ProcEvent['type'], number> = {
  stall: 0,
  answer: 1,
  term: 2,
  kill: 3,
  wait: 4,
  endParent: 5,
}

export default function LinuxProcessSignals() {
  const [handles, setHandles] = useState(true)
  return (
    <VisualFrame id="linux-process-signals">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="load.py handles TERM" pressed={handles} onChange={setHandles} />
          </div>
          <LinuxSim
            key={String(handles)}
            machine={signals(handles)}
            still={reducedMotion}
            label="Do"
            actions={() => [
              { label: 'Disk stalls', event: { type: 'stall' } },
              { label: 'Disk answers', event: { type: 'answer' } },
              { label: 'kill -TERM', event: { type: 'term' } },
              { label: 'kill -KILL', event: { type: 'kill' } },
              { label: 'run.sh waits', event: { type: 'wait' } },
              { label: 'End run.sh', event: { type: 'endParent' } },
            ]}
            facts={(p) => [
              { name: 'state of 4211', value: p.loader === 'gone' ? 'gone' : p.loader },
              { name: 'pending signal', value: p.pending ?? 'none' },
              { name: 'exit status', value: p.status === null ? 'none yet' : String(p.status) },
              {
                name: 'parent of 4211',
                value: p.loader === 'gone' ? 'none' : p.parent ? 'run.sh (4200)' : 'PID 1',
              },
            ]}
            code={(_, event) => (
              <CodePanel label="shell" lines={CODE} current={event ? LINE[event.type] : []} />
            )}
          >
            {(p) => (
              <div className="boxes boxes--3">
                <Place name="run.sh · 4200" kind="process" stack empty="ended">
                  {p.parent && <Token id="sh">bash run.sh</Token>}
                </Place>
                <Place name="load.py · 4211" kind="process" stack empty="gone">
                  {p.loader !== 'gone' && (
                    <Token
                      id="py"
                      rev={p.loader}
                      {...(p.loader === 'D'
                        ? { state: 'waiting', word: 'D' }
                        : p.loader === 'Z'
                          ? { state: 'stale', word: 'Z' }
                          : { state: 'active', word: 'R' })}
                    >
                      python3 load.py
                    </Token>
                  )}
                </Place>
                <Place name="Disk" kind="store" stack empty="no lock file">
                  {p.lock && (
                    <Token
                      id="lock"
                      {...(p.loader === 'Z' || p.loader === 'gone'
                        ? { state: 'failed', word: 'left behind' }
                        : {})}
                    >
                      load.lock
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

/** Learn step 1: what the shell does for one command. */
export function LinuxForkExec() {
  return (
    <MachineView
      id="linux-fork-exec"
      machine={lifecycle}
      actions={(s) => [
        { label: LIFE[s.step + 1]?.button ?? 'wait', event: Math.min(s.step + 1, LIFE.length) },
      ]}
    >
      {(s) => (
        <div className="boxes">
          <Place name="Parent" kind="process" stack>
            <Token id="sh">PID 900 bash</Token>
          </Place>
          <Place name="Child" kind="process" stack empty="no child">
            {LIFE[s.step]?.child && (
              <Token id="child" rev={s.step} from="sh">
                {LIFE[s.step]?.child}
              </Token>
            )}
          </Place>
        </div>
      )}
    </MachineView>
  )
}

const LETTERS = (Object.keys(STATES) as StateLetter[]).map((value) => ({ value, label: value }))

/** Learn step 2: each state waits for something different. */
export function LinuxProcStates() {
  const [s, setS] = useState<StateLetter>('R')
  const info = STATES[s]
  return (
    <ChoiceView
      id="linux-proc-states"
      controls={<Choice label="STAT" options={LETTERS} value={s} onChange={setS} />}
      note={`${s} is ${info.name}. It moves on with ${info.waits}.`}
    >
      <CodePanel label="ps -o stat,cmd" lines={['STAT CMD', info.line]} current={1} />
      <Place name="Waiting for" stack>
        <Token id="waits" rev={s}>
          {info.waits}
        </Token>
      </Place>
    </ChoiceView>
  )
}

/** Learn step 4: a child outlives its parent. */
export function LinuxOrphan() {
  const [ended, setEnded] = useState(false)
  return (
    <ChoiceView
      id="linux-orphan"
      controls={<Toggle label="The parent exits" pressed={ended} onChange={setEnded} />}
      note={
        ended
          ? 'The child runs on. PID 1 is its parent now and will collect it when it ends.'
          : 'run.sh is the parent. It will collect the child with wait.'
      }
    >
      <div className="boxes">
        <Place name="PID 1" kind="process" stack empty="no extra child">
          {ended && (
            <Token id="child" state="active" word="adopted">
              sleep 600 (4300)
            </Token>
          )}
        </Place>
        <Place name="run.sh · 4200" kind="process" stack empty="ended">
          {!ended && <Token id="child">sleep 600 (4300)</Token>}
        </Place>
      </div>
    </ChoiceView>
  )
}
