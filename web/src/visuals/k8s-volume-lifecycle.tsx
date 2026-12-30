import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  ACCESS,
  misfit,
  pick,
  PVS,
  VOLUMES,
  type Access,
  type AskMode,
  type Mode,
  type Policy,
  type VolumeEvent,
  type VolumeState,
} from './models/k8s-capacity'

const same = <T extends string>(...values: T[]) => values.map((v) => ({ value: v, label: v }))

function Life({ mode, policy, still }: { mode: Mode; policy: Policy; still: boolean }) {
  const sim = useSim(VOLUMES[`${mode} ${policy}`])
  const { claim, pod, volumes } = sim.state
  return (
    <>
      <Scene still={still}>
        <div className="boxes boxes--3">
          <Place name="Pod" kind="process" stack empty="no pod">
            {pod && (
              <Token id="pod" state="active" word="writes orders">
                orders-db
              </Token>
            )}
          </Place>
          <Place name="Claim (PVC)" stack empty="no claim">
            {claim && (
              <Token
                id="claim"
                rev={claim.state}
                state={claim.state === 'Bound' ? 'active' : 'waiting'}
                word={claim.state}
              >
                orders-data{claim.volume !== null && ` → pv-${claim.volume}`}
              </Token>
            )}
          </Place>
          <Place name="Volumes (PV) with their disks" kind="store" stack empty="no volume">
            {volumes.map((v) => (
              <Token
                key={v.id}
                id={`pv-${v.id}`}
                rev={`${v.state} ${v.data}`}
                state={
                  v.state === 'Bound' ? 'active' : v.state === 'Released' ? 'stale' : 'waiting'
                }
                word={v.state}
              >
                pv-{v.id}: <strong>{v.data ? 'orders on it' : 'empty disk'}</strong>
              </Token>
            ))}
          </Place>
        </div>
      </Scene>
      <SimActions<VolumeState, VolumeEvent>
        sim={sim}
        label="Do"
        actions={[
          { label: 'Create the claim', event: { type: 'claim' } },
          { label: 'Start the pod', event: { type: 'pod' } },
          { label: 'Delete the pod', event: { type: 'stop' } },
          { label: 'Delete the claim', event: { type: 'delete' } },
          { label: 'Clear the claimRef', event: { type: 'clear' } },
        ]}
      />
      <SimPlayer sim={sim} />
    </>
  )
}

export default function K8sVolumeLifecycle() {
  const [mode, setMode] = useState<Mode>('WaitForFirstConsumer')
  const [policy, setPolicy] = useState<Policy>('Delete')
  return (
    <VisualFrame id="k8s-volume-lifecycle">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Choice
            label="volumeBindingMode"
            options={same<Mode>('WaitForFirstConsumer', 'Immediate')}
            value={mode}
            onChange={setMode}
          />
          <Choice
            label="reclaimPolicy"
            options={same<Policy>('Delete', 'Retain')}
            value={policy}
            onChange={setPolicy}
          />
          <CodePanel
            label="StorageClass"
            lines={[
              'kind: StorageClass',
              'metadata: { name: fast }',
              `reclaimPolicy: ${policy}`,
              'volumeBindingMode:',
              `  ${mode}`,
            ]}
          />
          <Life key={mode + policy} mode={mode} policy={policy} still={reducedMotion} />
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: every property must fit. */
export function K8sClaimMatch() {
  const [size, setSize] = useState(20)
  const [mode, setMode] = useState<AskMode>('RWO')
  const [cls, setCls] = useState<'manual' | 'nfs'>('manual')
  const ask = { size, mode, cls }
  const best = pick(ask)
  return (
    <VisualFrame id="k8s-claim-match">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="The claim asks for"
            min={5}
            max={60}
            step={5}
            value={size}
            onChange={setSize}
            format={(v) => `${v} GiB`}
          />
          <Choice
            label="Access mode"
            options={same<AskMode>('RWO', 'RWX')}
            value={mode}
            onChange={setMode}
          />
          <Choice
            label="Class"
            options={same<'manual' | 'nfs'>('manual', 'nfs')}
            value={cls}
            onChange={setCls}
          />
          <Scene still={reducedMotion}>
            <Place name="Free volumes" kind="store" stack>
              {PVS.map((pv) => {
                const why = misfit(pv, ask)
                return (
                  <Token
                    key={pv.name}
                    id={pv.name}
                    rev={`${why} ${best?.name === pv.name}`}
                    {...(best === pv
                      ? { state: 'active' as const, word: 'bound' }
                      : why
                        ? { state: 'stale' as const, word: why }
                        : { word: 'fits, but larger' })}
                  >
                    <strong>{pv.name}</strong> {pv.size} GiB, {pv.mode}, {pv.cls}
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {best
              ? `The claim gets all ${best.size} GiB of ${best.name}, although it asked for ${size}.`
              : 'No volume fits, so the claim stays Pending until one does.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const PODS = ['pod 1 on node-1', 'pod 2 on node-1', 'pod 3 on node-2']

/** Learn step 5: nodes, or pods. */
export function K8sAccessModes() {
  const [access, setAccess] = useState<Access>('RWO')
  const { pods, note } = ACCESS[access]
  return (
    <VisualFrame id="k8s-access-modes">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Access mode of the volume"
            options={same<Access>('RWO', 'RWX', 'RWOP')}
            value={access}
            onChange={setAccess}
          />
          <Scene still={reducedMotion}>
            <Place name="Three pods want the volume, in this order" stack>
              {PODS.map((p, i) => (
                <Token
                  key={p}
                  id={p}
                  rev={String(pods[i])}
                  {...(pods[i]
                    ? { state: 'active' as const, word: 'mounted' }
                    : { state: 'waiting' as const, word: 'waits' })}
                >
                  {p}
                </Token>
              ))}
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
