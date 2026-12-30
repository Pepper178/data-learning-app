import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  API_MINOR,
  KUBELETS,
  NODES,
  skew,
  UPGRADE,
  type Kubelet,
  type NodeName,
} from './models/k8s-setup'
import { PredictOnce } from './predict-once'

export default function K8sClusterUpgrade() {
  const sim = useSim(UPGRADE)
  const [node, setNode] = useState<NodeName>('cp1')
  const { s } = sim.state
  return (
    <VisualFrame id="k8s-cluster-upgrade">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {NODES.map((n) => (
                <Place
                  key={n}
                  name={n}
                  stack
                  {...(s.cordoned.includes(n)
                    ? { state: 'waiting' as const, word: 'SchedulingDisabled' }
                    : { word: 'Ready' })}
                >
                  {n === 'cp1' && (
                    <Token
                      id="api"
                      rev={s.api}
                      {...(s.api === 37 && { state: 'new' as const, word: 'upgraded' })}
                    >
                      API server <strong>1.{s.api}</strong>
                    </Token>
                  )}
                  <Token
                    id={`kubelet-${n}`}
                    rev={s.kubelet[n]}
                    {...(s.kubelet[n] === 37 && { state: 'new' as const, word: 'upgraded' })}
                  >
                    kubelet <strong>1.{s.kubelet[n]}</strong>
                  </Token>
                  {s.pods.map(
                    (p, i) =>
                      p === n && (
                        <Token key={i} id={`pod-${i}`} state="active" word="serving">
                          orders-api {i + 1}
                        </Token>
                      ),
                  )}
                </Place>
              ))}
            </div>
          </Scene>
          <SimActions
            sim={sim}
            label="Control plane"
            actions={[{ label: 'kubeadm upgrade apply', event: { type: 'apply' } }]}
          />
          <Choice
            label="Node"
            options={NODES.map((n) => ({ value: n, label: n }))}
            value={node}
            onChange={setNode}
          />
          <SimActions
            sim={sim}
            label={`On ${node}`}
            actions={[
              { label: 'Drain', event: { type: 'drain', node } },
              { label: 'Upgrade the kubelet', event: { type: 'kubelet', node } },
              { label: 'Uncordon', event: { type: 'uncordon', node } },
            ]}
          />
          <CodePanel
            label={s.stopped ? 'Last command, stopped by a rule' : 'Last command'}
            lines={s.command.split('\n')}
            current={0}
          />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: how old a kubelet may be. */
export function K8sVersionSkew() {
  const [kubelet, setKubelet] = useState<Kubelet>('36')
  const { ok, note } = skew(kubelet)
  return (
    <VisualFrame id="k8s-version-skew">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Kubelet version"
            options={KUBELETS.map((k) => ({ value: k, label: `1.${k}` }))}
            value={kubelet}
            onChange={setKubelet}
          />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="Control plane" stack>
                <Token id="api">
                  API server <strong>1.{API_MINOR}</strong>
                </Token>
              </Place>
              <Place name="Worker" stack>
                <Token
                  id="kubelet"
                  rev={kubelet}
                  {...(ok
                    ? { state: 'active' as const, word: 'supported' }
                    : { state: 'failed' as const, word: 'not supported' })}
                >
                  kubelet <strong>1.{kubelet}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
