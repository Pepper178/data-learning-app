import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  BOOTSTRAP,
  JOIN,
  nodeReady,
  STATIC,
  WORKERS,
  type JoinCase,
  type StaticEvent,
  type StaticState,
} from './models/k8s-setup'
import { PredictOnce } from './predict-once'

export default function K8sKubeadmBootstrap() {
  const sim = useSim(BOOTSTRAP)
  const { s } = sim.state
  const ready = nodeReady(s)
  const nodes = [...(s.init ? ['cp1'] : []), ...s.joined]
  return (
    <VisualFrame id="k8s-kubeadm-bootstrap">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="kubectl get nodes" stack empty="no cluster yet">
                {nodes.map((n) => (
                  <Token
                    key={n}
                    id={n}
                    rev={String(ready)}
                    {...(ready
                      ? { state: 'active' as const, word: 'Ready' }
                      : { state: 'waiting' as const, word: 'NotReady' })}
                  >
                    {n}
                  </Token>
                ))}
              </Place>
              <Place name="kube-system pods" stack empty="none">
                {s.init && <Token id="control">etcd, API server, scheduler, controllers</Token>}
                {s.init && (
                  <Token
                    id="dns"
                    rev={String(ready)}
                    {...(ready
                      ? { word: 'Running' }
                      : { state: 'waiting' as const, word: 'Pending' })}
                  >
                    CoreDNS
                  </Token>
                )}
                {s.network && <Token id="cni">network plugin, one per node</Token>}
              </Place>
              <Place name="Join token" stack empty="not created">
                {s.init && (
                  <Token
                    id="token"
                    rev={String(s.token)}
                    {...(s.token
                      ? { state: 'active' as const, word: 'valid' }
                      : { state: 'failed' as const, word: 'expired' })}
                  >
                    bootstrap token
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <SimActions
            sim={sim}
            label="Run"
            actions={[
              { label: 'kubeadm init on cp1', event: { type: 'init' } },
              { label: 'Apply the network plugin', event: { type: 'network' } },
              ...WORKERS.map((node) => ({
                label: `Join ${node}`,
                event: { type: 'join', node } as const,
              })),
              { label: 'Create a new token', event: { type: 'token' } },
              { label: 'Wait 25 hours', event: { type: 'day' } },
            ]}
          />
          <CodePanel label="Terminal, shortened" lines={s.shell} current={0} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the file decides, not the API. */
export function K8sStaticPods() {
  const sim = useSim(STATIC)
  const { file, deletes } = sim.state
  return (
    <VisualFrame id="k8s-static-pods">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="/etc/kubernetes/manifests" kind="store" stack empty="no file for etcd">
                {file && <Token id="file">etcd.yaml</Token>}
              </Place>
              <Place name="kubelet on cp1" kind="process" stack empty="etcd is stopped">
                {file && (
                  <Token id="run" from="file" state="active" word="running">
                    etcd container
                  </Token>
                )}
              </Place>
              <Place name="API server shows" stack empty="nothing: it has no etcd">
                {file && (
                  <Token
                    id="mirror"
                    rev={deletes}
                    from="run"
                    word={deletes ? 'created again' : 'copy'}
                  >
                    pod etcd-cp1
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<StaticState, StaticEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'kubectl delete pod etcd-cp1', event: { type: 'delete' } },
              { label: 'Move etcd.yaml away', event: { type: 'move' } },
              { label: 'Move etcd.yaml back', event: { type: 'back' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const JOINS: readonly { value: JoinCase; label: string }[] = [
  { value: 'good', label: 'Right token and hash' },
  { value: 'expired', label: 'Expired token' },
  { value: 'other', label: 'Another server answers' },
]

/** Learn step 4: each side checks the other one. */
export function K8sJoinToken() {
  const [pick, setPick] = useState<JoinCase>('good')
  const { cluster, node, note } = JOIN[pick]
  return (
    <VisualFrame id="k8s-join-token">
      {({ reducedMotion }) => (
        <>
          <Choice label="The join command meets" options={JOINS} value={pick} onChange={setPick} />
          <Scene still={reducedMotion}>
            <Place name="Checks during kubeadm join" stack>
              <Token
                id="hash"
                rev={String(cluster)}
                {...(cluster
                  ? { state: 'active' as const, word: 'trusted' }
                  : { state: 'failed' as const, word: 'node stops' })}
              >
                The node checks the server: does the CA match the <strong>hash</strong>?
              </Token>
              <Token
                id="token"
                rev={pick}
                {...(node
                  ? { state: 'active' as const, word: 'accepted' }
                  : cluster
                    ? { state: 'failed' as const, word: 'refused' }
                    : { state: 'stale' as const, word: 'not reached' })}
              >
                The cluster checks the node: is the <strong>token</strong> valid?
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
