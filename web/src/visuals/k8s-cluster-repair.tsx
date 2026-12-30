import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  CONDITIONS,
  FAULTS,
  LOOK_LABEL,
  LOOKS,
  output,
  PROOF,
  REPAIR,
  REPAIRS,
  REPORT,
  TRACES,
  type Fault,
  type Silence,
  type Trace,
} from './models/k8s-operations'

function Cluster({ fault, still }: { fault: Fault; still: boolean }) {
  const sim = useSim(REPAIRS[fault])
  const s = sim.state
  const proved = s.seen.includes(PROOF[fault])
  return (
    <div className="sim-columns">
      <SimActions
        sim={sim}
        label="Look at"
        actions={LOOKS.map((look) => ({
          label: LOOK_LABEL[look],
          event: { type: 'look', look } as const,
        }))}
      />
      <CodePanel
        label="Terminal, shortened"
        lines={s.last ? output(fault, s.last, s.repaired) : ['# choose where to look']}
        current={0}
      />
      <Scene still={still}>
        <Place name="Your work" stack>
          <Token id="report" word={s.repaired ? 'solved' : 'open'}>
            Report: {REPORT[fault]}
          </Token>
          <Token
            id="proof"
            rev={String(proved)}
            {...(proved
              ? { state: 'active' as const, word: 'found' }
              : { state: 'waiting' as const, word: 'not found yet' })}
          >
            Cause
          </Token>
          <Token
            id="repair"
            rev={String(s.repaired)}
            {...(s.repaired
              ? { state: 'active' as const, word: 'done' }
              : { state: 'waiting' as const, word: 'not done' })}
          >
            Repair
          </Token>
        </Place>
      </Scene>
      <SimActions
        sim={sim}
        label="Repair"
        actions={FAULTS.map((f) => ({
          label: REPAIR[f].label,
          event: { type: 'repair', fault: f } as const,
        }))}
      />
      <SimPlayer sim={sim} />
    </div>
  )
}

export default function K8sClusterRepair() {
  const [fault, setFault] = useState<Fault>('kubelet')
  return (
    <VisualFrame id="k8s-cluster-repair">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Report"
            options={FAULTS.map((f) => ({ value: f, label: REPORT[f] }))}
            value={fault}
            onChange={setFault}
          />
          <Cluster key={fault} fault={fault} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const SILENCES: readonly { value: Silence; label: string }[] = [
  { value: 'ok', label: 'Healthy' },
  { value: 'disk', label: 'Disk almost full' },
  { value: 'silent', label: 'Kubelet is down' },
]

/** Learn step 1: True, False and Unknown. */
export function K8sNodeConditions() {
  const [pick, setPick] = useState<Silence>('ok')
  const c = CONDITIONS[pick]
  return (
    <VisualFrame id="k8s-node-conditions">
      {({ reducedMotion }) => (
        <>
          <Choice label="The node is" options={SILENCES} value={pick} onChange={setPick} />
          <Scene still={reducedMotion}>
            <Place name="kubectl describe node worker-1" stack>
              <Token
                id="ready"
                rev={c.ready}
                state={c.ready === 'True' ? 'active' : 'failed'}
                word={c.ready}
              >
                Ready
              </Token>
              <Token
                id="disk"
                rev={c.disk}
                state={c.disk === 'False' ? 'active' : 'failed'}
                word={c.disk}
              >
                DiskPressure
              </Token>
              <Token
                id="taint"
                rev={c.taint}
                state={c.taint === 'none' ? 'idle' : 'waiting'}
                word=""
              >
                Taint: <strong>{c.taint}</strong>
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {c.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const TRACE_OPTIONS: readonly { value: Trace; label: string }[] = [
  { value: 'none', label: 'No container' },
  { value: 'exited', label: 'Exited container' },
  { value: 'running', label: 'Running container' },
]

/** Learn step 3: the trace says where to read on. */
export function K8sControlPlaneDown() {
  const [trace, setTrace] = useState<Trace>('none')
  const { lines, next, note } = TRACES[trace]
  return (
    <VisualFrame id="k8s-control-plane-down">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="kubectl is refused, and crictl shows"
            options={TRACE_OPTIONS}
            value={trace}
            onChange={setTrace}
          />
          <CodePanel label="Terminal on cp1" lines={lines} current={1} />
          <Scene still={reducedMotion}>
            <Place name="Read next">
              <Token id="next" rev={trace} state="active" word="here">
                <strong>{next}</strong>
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
