import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  alive,
  HA,
  hasQuorum,
  LEASE,
  quorum,
  SIZES,
  survives,
  type LeaseEvent,
  type LeaseState,
  type Size,
} from './models/k8s-control-plane'
import { PredictOnce } from './predict-once'

function Cluster({ size, still }: { size: Size; still: boolean }) {
  const sim = useSim(HA[size])
  const { s } = sim.state
  const enough = hasQuorum(s)
  return (
    <div className="sim-columns">
      <Scene still={still}>
        <div className="boxes boxes--3">
          {s.up.map((on, i) => (
            <Place
              key={i}
              name={`cp${i + 1}`}
              stack
              empty="nothing runs"
              {...(!on && { state: 'failed' as const, word: 'stopped' })}
            >
              {on && <Token id={`etcd-${i}`}>etcd member</Token>}
              {on && (
                <Token
                  id={`api-${i}`}
                  rev={String(enough)}
                  {...(enough
                    ? { word: 'accepts changes' }
                    : { state: 'failed' as const, word: 'cannot save' })}
                >
                  API server
                </Token>
              )}
              {s.holder === i && (
                <Token id="lease" state="active" word="working">
                  scheduler lease
                </Token>
              )}
            </Place>
          ))}
        </div>
        <Place name="Workers" stack>
          <Token id="app" rev={s.replicas} state="active" word="serving customers">
            orders-api: <strong>{s.replicas}</strong> pods
          </Token>
        </Place>
      </Scene>
      <div className="readouts">
        <Readout
          value={`${alive(s)} of ${s.up.length}`}
          label={`members run, ${quorum(s.up.length)} needed`}
          tone={enough ? 'good' : 'bad'}
        />
      </div>
      <SimActions
        sim={sim}
        label="Do"
        actions={[
          { label: 'Add one orders-api pod', event: { type: 'write' } },
          ...s.up.map((on, node) => ({
            label: `${on ? 'Stop' : 'Start'} cp${node + 1}`,
            event: { type: 'toggle', node } as const,
          })),
        ]}
      />
      <CodePanel
        label="Terminal, shortened"
        lines={[
          '$ kubectl scale deploy orders-api',
          s.result === null
            ? '# not run in this situation yet'
            : s.result === 'saved'
              ? 'deployment.apps/orders-api scaled'
              : alive(s)
                ? 'Error: etcdserver: timed out'
                : 'connection refused',
        ]}
        current={1}
      />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
    </div>
  )
}

export default function K8sHaControlPlane() {
  const [size, setSize] = useState<Size>('3')
  return (
    <VisualFrame id="k8s-ha-control-plane">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Control plane nodes"
            options={SIZES.map((v) => ({ value: v, label: v }))}
            value={size}
            onChange={setSize}
          />
          <Cluster key={size} size={size} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one works, one waits. */
export function K8sLeaderLease() {
  const sim = useSim(LEASE)
  const { holder, running } = sim.state
  return (
    <VisualFrame id="k8s-leader-lease">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {(['cp1', 'cp2'] as const).map((n) => (
                <Place key={n} name={n} kind="process" stack>
                  <Token
                    id={n}
                    rev={`${holder} ${running[n]}`}
                    {...(!running[n]
                      ? { state: 'failed' as const, word: 'stopped' }
                      : holder === n
                        ? { state: 'active' as const, word: 'working' }
                        : { state: 'waiting' as const, word: 'waiting' })}
                  >
                    controller manager
                  </Token>
                </Place>
              ))}
              <Place name="Lease in kube-system" kind="store" stack>
                <Token id="lease" rev={holder ?? ''}>
                  holder: <strong>{holder}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <MiniSim<LeaseState, LeaseEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Stop cp1', event: { type: 'stop' } },
              { label: 'Let the lease run out', event: { type: 'expire' } },
              { label: 'Start cp1 again', event: { type: 'start' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: why even numbers do not help. */
export function K8sQuorumSize() {
  const [members, setMembers] = useState(3)
  const may = survives(members)
  const smaller = members > 1 && survives(members - 1) === may
  return (
    <VisualFrame id="k8s-quorum-size">
      {({ reducedMotion }) => (
        <>
          <Slider label="etcd members" min={1} max={7} value={members} onChange={setMembers} />
          <Scene still={reducedMotion}>
            <Place name="Members">
              {Array.from({ length: members }, (_, i) => (
                <Token
                  key={i}
                  id={`m${i}`}
                  rev={members}
                  {...(i < quorum(members)
                    ? { state: 'active' as const, word: 'needed' }
                    : { state: 'stale' as const, word: 'may fail' })}
                >
                  etcd {i + 1}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {`${members} ${members === 1 ? 'member needs' : 'members need'} ${quorum(members)} for a write, so ${may === 0 ? 'none' : may} may fail.`}
            {smaller && ` ${members - 1} would survive just as many.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
