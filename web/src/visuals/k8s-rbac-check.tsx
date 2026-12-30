import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { CheckList, Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import {
  CALLS,
  check,
  GATES,
  REACH,
  REQUESTS,
  RESOURCES,
  type Binding,
  type Call,
  type Reach,
  type Request,
  type RequestId,
  type Resource,
  type RoleKind,
} from './models/k8s-control-plane'

const wording = (r: Request) => `${r.verb} ${r.resource}${r.namespace ? ` in ${r.namespace}` : ''}`
const command = (r: Request) => [
  `$ kubectl auth can-i ${r.verb} \\`,
  `    ${r.resource}${r.namespace ? ` -n ${r.namespace}` : ''} \\`,
  '    --as $ANALYST',
]
const same = (v: string) => ({ value: v, label: v })

export default function K8sRbacCheck() {
  const [id, setId] = useState<RequestId>('logs-bi')
  const [role, setRole] = useState<RoleKind>('Role')
  const [resources, setResources] = useState<ReadonlySet<Resource>>(new Set<Resource>(['pods']))
  const [binding, setBinding] = useState<Binding>('none')
  const request = REQUESTS.find((r) => r.id === id) ?? REQUESTS[0]
  const rules = { role, resources, binding }
  const answer = check(rules, request)
  return (
    <VisualFrame id="k8s-rbac-check">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Choice
            label="Service account analyst in namespace bi wants to"
            options={REQUESTS.map((r) => ({ value: r.id, label: wording(r) }))}
            value={id}
            onChange={setId}
          />
          <Choice
            label="Kind of role"
            options={[same('Role'), same('ClusterRole')] as { value: RoleKind; label: string }[]}
            value={role}
            onChange={setRole}
          />
          <CheckList
            label="The rules list (get, list)"
            options={RESOURCES}
            value={resources}
            onChange={setResources}
          />
          <Choice
            label="Binding for analyst"
            options={
              [
                { value: 'none', label: 'none' },
                { value: 'RoleBinding', label: 'RoleBinding in bi' },
                same('ClusterRoleBinding'),
              ] as { value: Binding; label: string }[]
            }
            value={binding}
            onChange={setBinding}
          />
          <CodePanel
            label="Ask the API server"
            lines={[...command(request), answer.allowed ? 'yes' : 'no']}
            current={3}
          />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="How the answer is found" stack>
                {answer.checks.map((c, i) => (
                  <Token
                    key={i}
                    id={`check-${i}`}
                    rev={c.text + String(c.ok)}
                    {...(c.ok
                      ? { state: 'active' as const, word: 'yes' }
                      : { state: 'failed' as const, word: 'no' })}
                  >
                    {c.text}
                  </Token>
                ))}
              </Place>
              <Place name="What these rules allow in all" stack>
                {REQUESTS.map((r) => {
                  const ok = check(rules, r).allowed
                  return (
                    <Token
                      key={r.id}
                      id={`all-${r.id}`}
                      rev={String(ok)}
                      {...(ok
                        ? { state: 'active' as const, word: 'allowed' }
                        : { state: 'stale' as const, word: 'forbidden' })}
                    >
                      {wording(r)}
                    </Token>
                  )
                })}
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {answer.why}
          </p>
        </div>
      )}
    </VisualFrame>
  )
}

const CALL_OPTIONS: readonly { value: Call; label: string }[] = [
  { value: 'expired', label: 'Expired certificate' },
  { value: 'norole', label: 'No role bound' },
  { value: 'quota', label: 'Quota is used up' },
  { value: 'fine', label: 'All in order' },
]

/** Learn step 1: which gate said no. */
export function K8sApiGates() {
  const [call, setCall] = useState<Call>('expired')
  const { stops, lines, note } = CALLS[call]
  return (
    <VisualFrame id="k8s-api-gates">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="lan creates a pod"
            options={CALL_OPTIONS}
            value={call}
            onChange={setCall}
          />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="API server" kind="process" stack>
                {GATES.map((gate, i) => (
                  <Token
                    key={gate}
                    id={gate}
                    rev={call}
                    {...(i < stops
                      ? { state: 'active' as const, word: 'passed' }
                      : i === stops
                        ? { state: 'failed' as const, word: 'stopped here' }
                        : { state: 'stale' as const, word: 'not reached' })}
                  >
                    {i + 1}. {gate}
                  </Token>
                ))}
              </Place>
              <Place name="etcd" kind="store" stack empty="nothing saved">
                {stops === GATES.length && (
                  <Token id="pod" from="Admission" state="new" word="saved">
                    pod etl
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <CodePanel label="What lan sees" lines={lines} />
          <p className="viz__note" aria-live="polite">
            {note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const REACH_OPTIONS: readonly { value: Reach; label: string }[] = [
  { value: 'role', label: 'Role + RoleBinding' },
  { value: 'cluster-in-ns', label: 'ClusterRole + RoleBinding' },
  { value: 'cluster', label: 'ClusterRole + ClusterRoleBinding' },
]

/** Learn step 2: the binding sets the reach. */
export function K8sRoleReach() {
  const [reach, setReach] = useState<Reach>('role')
  const { namespaces, note } = REACH[reach]
  return (
    <VisualFrame id="k8s-role-reach">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Account agent gets pod-reader by"
            options={REACH_OPTIONS}
            value={reach}
            onChange={setReach}
          />
          <Scene still={reducedMotion}>
            <Place name="Can agent read the pods of a namespace?" stack>
              {REACH.cluster.namespaces.map((n) => (
                <Token
                  key={n}
                  id={n}
                  rev={String(namespaces.includes(n))}
                  {...(namespaces.includes(n)
                    ? { state: 'active' as const, word: 'yes' }
                    : { state: 'stale' as const, word: 'no' })}
                >
                  {n}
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
