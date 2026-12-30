import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'
import {
  CALLERS,
  PATHS,
  pathMatch,
  route,
  type Caller,
  type From,
  type GatewayRequest,
  type PathRule,
} from './models/k8s-traffic'

const pick = <T extends string>(...values: T[]) => values.map((v) => ({ value: v, label: v }))

export default function K8sGatewayRouting() {
  const [host, setHost] = useState<GatewayRequest['host']>('shop.example.com')
  const [path, setPath] = useState<GatewayRequest['path']>('/orders/17')
  const [from, setFrom] = useState<From>('Same')
  const [ready, setReady] = useState(true)
  const { stops, status, note } = route({ from, ready }, { host, path })
  const failed = stops.findIndex((s) => s.state === 'failed')
  return (
    <VisualFrame id="k8s-gateway-routing">
      {({ reducedMotion }) => (
        <div className="sim-columns">
          <Choice
            label="Request to host"
            options={pick<GatewayRequest['host']>('shop.example.com', 'old.example.com')}
            value={host}
            onChange={setHost}
          />
          <Choice
            label="Path"
            options={pick<GatewayRequest['path']>('/orders/17', '/ordersheet', '/cart')}
            value={path}
            onChange={setPath}
          />
          <Choice
            label="The Gateway in infra accepts routes from"
            options={[
              { value: 'Same', label: 'its own namespace' },
              { value: 'All', label: 'all namespaces' },
            ]}
            value={from}
            onChange={setFrom}
          />
          <Toggle label="Pods of orders-api are ready" pressed={ready} onChange={setReady} />
          <CodePanel
            label="Gateway in infra, HTTPRoute in sales"
            lines={[
              '# Gateway',
              'allowedRoutes:',
              `  namespaces: { from: ${from} }`,
              '# HTTPRoute',
              'hostnames: [shop.example.com]',
              'matches:',
              '- path:',
              '    type: PathPrefix',
              '    value: /orders',
              'backendRefs:',
              '- { name: orders-api, port: 80 }',
            ]}
            current={[2, 4, 8, 10][failed] ?? 10}
          />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="The way of the request" kind="process" stack>
                {stops.map((s, i) => (
                  <Token
                    key={s.text}
                    id={`stop-${i}`}
                    rev={s.state}
                    state={
                      s.state === 'passed' ? 'active' : s.state === 'failed' ? 'failed' : 'stale'
                    }
                    word={
                      s.state === 'failed' ? 'no' : s.state === 'passed' ? 'yes' : 'not reached'
                    }
                  >
                    {s.text}
                  </Token>
                ))}
              </Place>
              <Place name="The client gets" stack>
                <Token
                  id="status"
                  rev={status}
                  {...(failed === -1
                    ? { state: 'active' as const, word: 'answered' }
                    : { state: 'failed' as const, word: 'error' })}
                >
                  <strong>{status}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {note}
          </p>
        </div>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: which Service type serves which caller. */
export function K8sServicePorts() {
  const [caller, setCaller] = useState<Caller>('inside')
  const { url, types, note } = CALLERS[caller]
  return (
    <VisualFrame id="k8s-service-ports">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Who calls"
            options={[
              { value: 'inside', label: 'A pod' },
              { value: 'node', label: 'A machine near the nodes' },
              { value: 'outside', label: 'A customer' },
            ]}
            value={caller}
            onChange={setCaller}
          />
          <CodePanel label="The address it uses" lines={[url]} />
          <Scene still={reducedMotion}>
            <Place name="Service types that answer there" stack>
              {CALLERS.inside.types.map((t) => (
                <Token
                  key={t}
                  id={t}
                  rev={String(types.includes(t))}
                  {...(types.includes(t)
                    ? { state: 'active' as const, word: 'yes' }
                    : { state: 'stale' as const, word: 'no' })}
                >
                  {t}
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

/** Learn step 3: Exact and Prefix. */
export function K8sPathMatch() {
  const [rule, setRule] = useState<PathRule>('Exact')
  return (
    <VisualFrame id="k8s-path-match">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="pathType for path /orders"
            options={pick<PathRule>('Exact', 'Prefix')}
            value={rule}
            onChange={setRule}
          />
          <Scene still={reducedMotion}>
            <Place name="Requests" stack>
              {PATHS.map((p) => (
                <Token
                  key={p}
                  id={p}
                  rev={String(pathMatch(rule, p))}
                  {...(pathMatch(rule, p)
                    ? { state: 'active' as const, word: 'to orders-api' }
                    : { state: 'stale' as const, word: 'no match' })}
                >
                  {p}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {rule === 'Exact'
              ? 'Exact means these characters and no others. Even a slash at the end is another path.'
              : 'Prefix compares the parts between the slashes. ordersheet is another word, so it does not match.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
