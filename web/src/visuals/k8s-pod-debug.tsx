import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  ACCOUNT,
  allows,
  CRASH,
  ENDINGS,
  MAX_WAIT_S,
  RBAC,
  READ,
  READS,
  type CrashEvent,
  type CrashState,
  type Ending,
  type RbacEvent,
  type RbacState,
  type ReadEvent,
  type ReadState,
  type Source,
} from './models/k8s-debug-views'
import {
  CASES,
  FIX_LABEL,
  MACHINES,
  progress,
  STAGES,
  type CaseId,
  type Progress,
} from './models/k8s-pod-debug'
import { PredictOnce } from './predict-once'

const TICKETS: readonly { value: CaseId; label: string }[] = [
  { value: 'crash', label: 'stock-sync restarts' },
  { value: 'pending', label: 'Training did not start' },
  { value: 'image', label: 'geo-api not up' },
  { value: 'oom', label: 'ingest-api drops requests' },
  { value: 'probe', label: 'orders-api is silent' },
  { value: 'quota', label: 'Month-end Job has no pod' },
]

const LOOK: Record<Progress, { state?: PartState; word: string }> = {
  unknown: { state: 'waiting', word: 'not known yet' },
  passed: { word: 'passed' },
  stuck: { state: 'failed', word: 'stuck here' },
  'not reached': { state: 'stale', word: 'not reached' },
}

function DebugCase({ id, still }: { id: CaseId; still: boolean }) {
  const sim = useSim(MACHINES[id])
  const { s } = sim.state
  const known = progress(s)
  const lines = s.screen
    ? [s.screen.command, ...(s.screen.lines.length > 0 ? s.screen.lines : ['# prints nothing'])]
    : ['# no command yet']
  return (
    // One column: the output belongs right under the command that printed it.
    <div className="sim-columns">
      <Scene still={still}>
        <Place name="What you know about the pod" stack>
          {STAGES.map((stage) => (
            <Token key={stage} id={stage} rev={known[stage]} {...LOOK[known[stage]]}>
              {stage}
            </Token>
          ))}
        </Place>
      </Scene>
      <SimActions
        sim={sim}
        label="Run a command"
        actions={[
          { label: 'get pods', event: { type: 'run', command: 'get' } },
          { label: 'describe pod', event: { type: 'run', command: 'describe' } },
          { label: 'logs', event: { type: 'run', command: 'logs' } },
          { label: 'logs --previous', event: { type: 'run', command: 'previous' } },
          { label: 'get events', event: { type: 'run', command: 'events' } },
        ]}
      />
      <div className="k8s-terminal">
        <CodePanel
          label="Terminal, output shortened"
          lines={lines}
          {...(s.screen && { current: 0 })}
        />
      </div>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Fix it"
        actions={CASES[id].fixes.map((fix) => ({
          label: FIX_LABEL[fix],
          event: { type: 'fix', fix } as const,
        }))}
      />
      <p className="viz__note">Names, times and values are examples.</p>
    </div>
  )
}

export default function K8sPodDebug() {
  const [id, setId] = useState<CaseId>('crash')
  return (
    <VisualFrame id="k8s-pod-debug">
      {({ reducedMotion }) => (
        <>
          <Choice label="Report from a colleague" options={TICKETS} value={id} onChange={setId} />
          <DebugCase key={id} id={id} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: each command opens other sources. */
export function K8sCommandSources() {
  const sim = useSim(READ)
  const { last } = sim.state
  const token = (id: Source, text: string) => (
    <Token
      id={id}
      {...(last && READS[last].includes(id) && { state: 'active' as const, word: 'read' })}
    >
      {text}
    </Token>
  )
  return (
    <VisualFrame id="k8s-command-sources">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="etcd, through the API server" kind="store" stack>
                {token('status', 'pod status: Running, restarts 1')}
                {token('last-state', 'last container: exit code 2')}
                {token('events', 'events: Pulled, Created, Started')}
              </Place>
              <Place name="Disk of the node" kind="store" stack>
                {token('old-log', '0.log, of the container that ended')}
                {token('new-log', '1.log, of the newest container')}
              </Place>
            </div>
          </Scene>
          <MiniSim<ReadState, ReadEvent>
            sim={sim}
            label="kubectl"
            actions={[
              { label: 'get pods', event: { type: 'read', with: 'get' } },
              { label: 'describe pod', event: { type: 'read', with: 'describe' } },
              { label: 'logs', event: { type: 'read', with: 'logs' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: CrashLoopBackOff is a wait that doubles up to a cap. */
export function K8sBackoff() {
  const sim = useSim(CRASH)
  const { waits } = sim.state
  return (
    <VisualFrame id="k8s-backoff">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Wait before each restart" stack empty="no crash yet">
              {waits.map((wait, i) => (
                <div key={i} className="bar-row">
                  <span className="bar-row__name">restart {i + 1}</span>
                  <span className="bar-row__track" aria-hidden="true">
                    <span
                      className="bar-row__fill"
                      style={{ width: `${(wait / MAX_WAIT_S) * 100}%` }}
                    />
                  </span>
                  <span className="bar-row__value">{wait === 0 ? 'at once' : `${wait} s`}</span>
                </div>
              ))}
            </Place>
          </Scene>
          <MiniSim<CrashState, CrashEvent>
            sim={sim}
            label="The app"
            actions={[
              { label: 'Crashes', event: { type: 'crash' } },
              { label: 'Runs well for 10 minutes', event: { type: 'healthy' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const ENDING_IDS = ['done', 'error', 'oom', 'term'] as const

/** Learn step 3: the number says who ended the process. */
export function K8sExitCodes() {
  const [id, setId] = useState<Ending>('error')
  const e = ENDINGS[id]
  return (
    <VisualFrame id="k8s-exit-codes">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="What happened"
            options={ENDING_IDS.map((value) => ({ value, label: ENDINGS[value].label }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            <Token id="who" rev={id} state={id === 'done' ? 'idle' : 'failed'} word={e.what}>
              Ended by <strong>{e.who}</strong>
            </Token>
          </Scene>
          <CodePanel
            label="kubectl describe pod, shortened"
            lines={['Terminated', `  Reason:    ${e.reason}`, `  Exit Code: ${e.code}`]}
            current={2}
          />
          <p className="viz__note" aria-live="polite">
            {e.sum}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a Role without a RoleBinding gives nobody anything. */
export function K8sRbac() {
  const sim = useSim(RBAC)
  const s = sim.state
  const answer =
    s.asked &&
    (allows(s, s.asked)
      ? ({ state: 'active', word: 'yes' } as const)
      : ({ state: 'failed', word: 'no: Forbidden' } as const))
  return (
    <VisualFrame id="k8s-rbac">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="Who asks" stack>
                <Token id="account">
                  service account <strong>{ACCOUNT}</strong>
                </Token>
                {s.asked && answer && (
                  <Token id="request" rev={sim.history.length} {...answer}>
                    {s.asked} configmaps?
                  </Token>
                )}
              </Place>
              <Place name="RBAC in namespace quality" kind="store" stack empty="no rules">
                {s.role && (
                  <Token id="role">
                    Role <strong>read-config</strong>: get, list on configmaps
                  </Token>
                )}
                {s.binding && (
                  <Token id="binding">
                    RoleBinding: <strong>read-config</strong> to {ACCOUNT}
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<RbacState, RbacEvent>
            sim={sim}
            label="kubectl"
            actions={[
              { label: 'auth can-i list', event: { type: 'ask', verb: 'list' } },
              { label: 'create role', event: { type: 'role' } },
              { label: 'create rolebinding', event: { type: 'bind' } },
              { label: 'auth can-i delete', event: { type: 'ask', verb: 'delete' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
