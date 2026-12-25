import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  connect,
  CONNECTIONS,
  MACHINE,
  PODS,
  POLICIES,
  POLICY_IDS,
  postgresAccepts,
  selecting,
  type PodName,
  type State,
} from './models/k8s-network-policy'
import {
  CLIENTS,
  DENY,
  FROM_NOTE,
  FROM_YAML,
  isolated,
  mayEnter,
  types,
  type DenyEvent,
  type DenyState,
  type From,
} from './models/k8s-policy-views'
import { PredictOnce } from './predict-once'

function PodBox({ s, pod }: { s: State; pod: PodName }) {
  return (
    <Place name={pod} kind="process" stack>
      {(['Ingress', 'Egress'] as const).map((direction) => {
        const by = selecting(s, pod, direction)
        return (
          <Token
            key={direction}
            id={`${pod}-${direction}`}
            rev={by.join()}
            {...(by.length > 0 &&
              (s.enforced
                ? { state: 'waiting', word: 'only what they allow' }
                : { state: 'stale', word: 'not enforced' }))}
          >
            <strong>{direction}</strong>: {by.length > 0 ? by.join(', ') : 'open, not selected'}
          </Token>
        )
      })}
    </Place>
  )
}

function Path({ s }: { s: State }) {
  const id = s.tried.at(-1)
  if (!id)
    return (
      <Place name="Connection" empty="not tried since the last change">
        {null}
      </Place>
    )
  const { from, to, port } = CONNECTIONS[id]
  const checks = connect(s, id)
  const ok = checks.every((c) => c.passed)
  return (
    <Place
      name="Connection"
      stack
      {...(ok
        ? { state: 'active' as const, word: 'connected' }
        : { state: 'failed' as const, word: 'blocked' })}
    >
      <Token id="connection" rev={id}>
        <strong>
          {from} → {to}:{port}
        </strong>
      </Token>
      {checks.map((c) => (
        <Token
          key={c.name}
          id={c.name}
          {...(c.passed ? { word: 'passes' } : { state: 'failed', word: 'stops here' })}
        >
          {c.name}
          <br />
          {c.why}
        </Token>
      ))}
    </Place>
  )
}

export default function K8sNetworkPolicy() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="k8s-network-policy">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label={s.shown ? 'The policy you applied last' : 'Policies in namespace data'}
                lines={s.shown ? POLICIES[s.shown].yaml : ['# none']}
              />
              <div className="readouts">
                <Readout value={postgresAccepts(s)} label="may enter postgres" />
              </div>
              <p className="viz__note">
                Example names. Each pod has the label app with its own name.
              </p>
            </>
          }
        >
          <Scene still={reducedMotion}>
            <p className="viz__stage">Namespace data · which policy selects which pod</p>
            <Place
              name="NetworkPolicies"
              kind="store"
              stack
              empty="none, so everything is open"
              {...(!s.enforced && { state: 'stale', word: 'stored, not enforced' })}
            >
              {s.on.map((id) => (
                <Token key={id} id={id}>
                  <strong>{id}</strong>
                  <br />
                  {POLICIES[id].says}
                </Token>
              ))}
            </Place>
            <div className="boxes boxes--3">
              {PODS.map((pod) => (
                <PodBox key={pod} s={s} pod={pod} />
              ))}
            </div>
            <Path s={s} />
          </Scene>
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Connect"
            actions={[
              {
                label: 'airflow-worker to postgres',
                event: { type: 'try', connection: 'airflow-postgres' },
              },
              {
                label: 'notebook to postgres',
                event: { type: 'try', connection: 'notebook-postgres' },
              },
              {
                label: 'airflow-worker to partner API',
                event: { type: 'try', connection: 'airflow-partner' },
              },
            ]}
          />
          <SimActions
            sim={sim}
            label="Policies"
            actions={POLICY_IDS.map((policy) => ({
              label: `${s.on.includes(policy) ? 'Delete' : 'Apply'} ${policy}`,
              event: { type: 'toggle', policy } as const,
            }))}
          />
          <SimActions
            sim={sim}
            label="Network plugin"
            actions={[
              {
                label: s.enforced ? 'Use one without policies' : 'Use one that enforces policies',
                event: { type: 'enforce', on: !s.enforced },
              },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

type Plugin = 'calico' | 'flannel'

/** Learn step 1: the API stores a policy, the network plugin makes it real. */
export function K8sPolicyEnforced() {
  const [plugin, setPlugin] = useState<Plugin>('calico')
  const [applied, setApplied] = useState(false)
  const blocked = applied && plugin === 'calico'
  return (
    <VisualFrame id="k8s-policy-enforced">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Network plugin"
              options={[
                { value: 'calico', label: 'Calico' },
                { value: 'flannel', label: 'Flannel alone' },
              ]}
              value={plugin}
              onChange={setPlugin}
            />
            <Toggle label="Policy redis-from-cart" pressed={applied} onChange={setApplied} />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="etcd" kind="store" stack empty="no policy">
                {applied && <Token id="policy">redis-from-cart: only cart may enter redis</Token>}
              </Place>
              <Place name="Kernel of the node" stack empty="no filter: every packet passes">
                {blocked && (
                  <Token id="rule" from="policy">
                    to redis: accept cart, drop the rest
                  </Token>
                )}
              </Place>
            </div>
            <Token
              id="packet"
              rev={String(blocked)}
              {...(blocked
                ? { state: 'failed', word: 'times out' }
                : { state: 'active', word: 'connects' })}
            >
              load-test in namespace staging → redis in namespace shop
            </Token>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {!applied
              ? 'No policy selects redis, so a pod from any namespace connects. Apply the policy and compare the two plugins.'
              : blocked
                ? 'Calico reads the policy from the API and writes filter rules on the node of redis. load-test is not cart, so its packets are dropped.'
                : 'The policy is stored and kubectl lists it, but Flannel writes no filter rules. The connection still works, and nothing warns you.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FROMS: readonly { value: From; label: string }[] = [
  { value: 'pod', label: 'Pod label' },
  { value: 'namespace', label: 'Namespace' },
  { value: 'both', label: 'Both, one entry' },
  { value: 'either', label: 'Both, two entries' },
]

/** Learn step 2: the same two selectors, and one dash that decides. */
export function K8sPolicyFrom() {
  const [from, setFrom] = useState<From>('pod')
  return (
    <VisualFrame id="k8s-policy-from">
      {({ reducedMotion }) => (
        <>
          <Choice label="The rule selects by" options={FROMS} value={from} onChange={setFrom} />
          <CodePanel label="Ingress rule of a policy in data" lines={FROM_YAML[from]} />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {(['data', 'bi'] as const).map((namespace) => (
                <Place
                  key={namespace}
                  name={`Namespace ${namespace}${namespace === 'bi' ? ', label team=bi' : ''}`}
                  stack
                >
                  {CLIENTS.filter((c) => c.namespace === namespace).map((c) => (
                    <Token
                      key={c.app}
                      id={`${c.namespace}-${c.app}`}
                      {...(mayEnter(from, c)
                        ? { state: 'active', word: 'may enter' }
                        : { state: 'stale', word: 'not allowed' })}
                    >
                      app=<strong>{c.app}</strong>
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {FROM_NOTE[from]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: deny all covers the pods nobody wrote a policy for. */
export function K8sDefaultDeny() {
  const sim = useSim(DENY)
  const s = sim.state
  return (
    <VisualFrame id="k8s-default-deny">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Who may enter the pods" stack>
              {s.pods.map((p) => (
                <Token
                  key={p.name}
                  id={p.name}
                  rev={`${s.deny} ${p.allowed}`}
                  {...(isolated(s, p)
                    ? { word: p.allowed ? `only ${p.allowed}` : 'nobody' }
                    : { state: 'failed', word: 'every pod in the cluster' })}
                >
                  <strong>{p.name}</strong>
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<DenyState, DenyEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Deploy superset', event: { type: 'deploy' } },
              { label: 'Apply deny-all-ingress', event: { type: 'deny' } },
              { label: 'Allow nginx to superset', event: { type: 'allow' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a missing field closes the other direction too. */
export function K8sPolicyTypes() {
  const [given, setGiven] = useState(false)
  const t = types({ egressRules: true, policyTypes: given })
  return (
    <VisualFrame id="k8s-policy-types">
      {({ reducedMotion }) => (
        <>
          <Toggle label="policyTypes: [Egress]" pressed={given} onChange={setGiven} />
          <CodePanel
            label="A policy meant for outgoing traffic"
            lines={[
              'spec:',
              '  podSelector: {}',
              ...(given ? ['  policyTypes: [Egress]'] : []),
              '  egress:',
              '  - to:',
              '    - ipBlock:',
              '        cidr: 203.0.113.0/24',
            ]}
            {...(given && { current: 2 })}
          />
          <Scene still={reducedMotion}>
            <Place name="Every pod in the namespace" kind="process" stack>
              <Token id="egress" state="waiting" word="only to 203.0.113.0/24">
                Egress
              </Token>
              <Token
                id="ingress"
                rev={String(t.ingress)}
                {...(t.ingress
                  ? { state: 'failed', word: 'closed: no ingress rule' }
                  : { word: 'open, not selected' })}
              >
                Ingress
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {t.ingress
              ? 'Without policyTypes, Kubernetes assumes Ingress, and adds Egress because there are egress rules. The policy has no ingress rules, so nobody may enter these pods.'
              : 'The policy now says that it is only about Egress. Incoming traffic is as open as before.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
