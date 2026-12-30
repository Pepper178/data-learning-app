import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  CRD,
  HASH,
  LOOP,
  type CrdEvent,
  type CrdState,
  type LogLevel,
  type LoopEvent,
  type LoopState,
} from './models/k8s-operations'

export default function K8sCrdOperator() {
  const sim = useSim(CRD)
  const s = sim.state
  return (
    <VisualFrame id="k8s-crd-operator">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="API server and etcd" kind="store" stack empty="does not know Backup">
                {s.crd && <Token id="crd">CRD: kind Backup</Token>}
                {s.object && <Token id="object">Backup nightly</Token>}
              </Place>
              <Place name="Operator" kind="process" stack empty="not installed">
                {s.operator && (
                  <Token
                    id="operator"
                    rev={String(s.crd)}
                    {...(s.crd
                      ? { state: 'active' as const, word: 'watching' }
                      : { state: 'failed' as const, word: 'kind not found' })}
                  >
                    backup-op
                  </Token>
                )}
              </Place>
              <Place name="What the operator made" stack empty="nothing">
                {s.job && (
                  <Token id="job" from="object" word="0 2 * * *">
                    CronJob nightly
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <SimActions<CrdState, CrdEvent>
            sim={sim}
            label="Apply"
            actions={[
              { label: 'CRD', event: { type: 'crd' } },
              { label: 'Operator', event: { type: 'operator' } },
              { label: 'Backup object', event: { type: 'object' } },
            ]}
          />
          <SimActions<CrdState, CrdEvent>
            sim={sim}
            label="Delete"
            actions={[
              { label: 'Delete the CronJob', event: { type: 'dropJob' } },
              { label: 'Delete the operator', event: { type: 'dropOperator' } },
              { label: 'Delete the CRD', event: { type: 'dropCrd' } },
            ]}
          />
          <CodePanel label="Terminal, shortened" lines={s.shell} current={0} />
          <SimPlayer sim={sim} />
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: new content, new name, new pods. */
export function K8sConfigHash() {
  const [level, setLevel] = useState<LogLevel>('debug')
  return (
    <VisualFrame id="k8s-config-hash">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="LOG_LEVEL in the generator"
            options={[
              { value: 'debug', label: 'debug' },
              { value: 'info', label: 'info' },
            ]}
            value={level}
            onChange={setLevel}
          />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="ConfigMap" kind="store" stack>
                <Token id="map" rev={level}>
                  <strong>{HASH[level]}</strong>
                </Token>
              </Place>
              <Place name="Pod template of the Deployment" stack>
                <Token id="template" rev={level} from="map">
                  configMapRef: <strong>{HASH[level]}</strong>
                </Token>
              </Place>
              <Place name="Pods" kind="process" stack>
                <Token id="pods" rev={level} from="template" state="active" word="running">
                  started with LOG_LEVEL={level}
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {`The content gives the name ${HASH[level]}. Other content gives another name, so the pod template changes, and a changed template starts a rollout.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: compare and correct. */
export function K8sOperatorLoop() {
  const sim = useSim(LOOP)
  const { wanted, real } = sim.state
  return (
    <VisualFrame id="k8s-operator-loop">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="Object (wanted)" kind="store" stack>
                <Token id="wanted" rev={wanted}>
                  instances: <strong>{wanted}</strong>
                </Token>
              </Place>
              <Place
                name="Database pods (real)"
                kind="process"
                stack
                {...(real === wanted
                  ? { word: 'as wanted' }
                  : { state: 'waiting' as const, word: 'different' })}
              >
                {Array.from({ length: real }, (_, i) => (
                  <Token key={i} id={`db-${i}`} state="active" word="running">
                    stock-db-{i + 1}
                  </Token>
                ))}
              </Place>
            </div>
          </Scene>
          <MiniSim<LoopState, LoopEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Ask for 3 instances', event: { type: 'want' } },
              { label: 'Lose one pod', event: { type: 'break' } },
              { label: 'Let the operator look', event: { type: 'look' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
