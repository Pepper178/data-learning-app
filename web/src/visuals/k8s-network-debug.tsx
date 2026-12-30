import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  COMMAND,
  DEBUG,
  FAULT_LABEL,
  FAULTS,
  lookups,
  NAMES,
  possible,
  result,
  REWRITE,
  TEST_LABEL,
  TESTS,
  type Fault,
  type LookupName,
  type RewriteEvent,
  type RewriteState,
} from './models/k8s-traffic'

function Case({ fault, still }: { fault: Fault; still: boolean }) {
  const sim = useSim(DEBUG[fault])
  const s = sim.state
  const left = possible(fault, s.ran)
  return (
    <div className="sim-columns">
      <p>
        Every ticket says the same: http://orders-api.sales does not answer from a pod in bi. The
        cause is another one each time.
      </p>
      <SimActions
        sim={sim}
        label="Test from a pod in bi"
        actions={TESTS.map((test) => ({
          label: TEST_LABEL[test],
          event: { type: 'run', test } as const,
        }))}
      />
      <CodePanel
        label="Terminal, shortened"
        lines={s.last ? [`$ ${COMMAND[s.last]}`, result(fault, s.last)] : ['# no test yet']}
        current={s.last ? 1 : 0}
      />
      <Scene still={still}>
        <div className="boxes boxes--3">
          <Place name="Your results" stack empty="none yet">
            {s.ran.map((t) => (
              <Token key={t} id={`ran-${t}`}>
                {TEST_LABEL[t]}: <strong>{result(fault, t)}</strong>
              </Token>
            ))}
          </Place>
          <Place name="Causes that still fit" stack>
            {FAULTS.map((f) => (
              <Token
                key={f}
                id={`fault-${f}`}
                rev={String(left.includes(f))}
                {...(s.solved && f === fault
                  ? { state: 'failed' as const, word: 'the cause' }
                  : left.includes(f)
                    ? { state: 'waiting' as const, word: 'possible' }
                    : { state: 'stale' as const, word: 'ruled out' })}
              >
                {FAULT_LABEL[f]}
              </Token>
            ))}
          </Place>
        </div>
      </Scene>
      <SimActions
        sim={sim}
        label="Name the cause"
        actions={FAULTS.map((f) => ({
          label: FAULT_LABEL[f],
          event: { type: 'name', fault: f } as const,
        }))}
      />
      <SimPlayer sim={sim} />
    </div>
  )
}

export default function K8sNetworkDebug() {
  const [index, setIndex] = useState('3')
  return (
    <VisualFrame id="k8s-network-debug">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Ticket"
            options={FAULTS.map((_, i) => ({ value: String(i), label: `Ticket ${i + 1}` }))}
            value={index}
            onChange={setIndex}
          />
          <Case key={index} fault={FAULTS[Number(index)] ?? 'dns'} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the node of the client rewrites the address. */
export function K8sServiceRewrite() {
  const sim = useSim(REWRITE)
  const { ready, sent, count } = sim.state
  return (
    <VisualFrame id="k8s-service-rewrite">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place name="Client pod" kind="process" stack>
                <Token id="call">
                  connects to <strong>10.96.7.7:80</strong>
                </Token>
              </Place>
              <Place name="Kernel rules on its node" stack>
                {ready.map((ip) => (
                  <Token key={ip} id={`rule-${ip}`}>
                    10.96.7.7 → {ip}
                  </Token>
                ))}
              </Place>
              <Place name="Packet on the network" stack empty="nothing sent yet">
                {sent && (
                  <Token id="packet" rev={count} from={`rule-${sent}`} state="active" word="sent">
                    to <strong>{sent}:8080</strong>
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <MiniSim<RewriteState, RewriteEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'Send a request', event: { type: 'send' } },
              { label: 'Make 10.244.1.5 unready', event: { type: 'fail' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: what the resolver tries, in order. */
export function K8sDnsSearch() {
  const [name, setName] = useState<LookupName>('cart')
  const tried = lookups(name)
  return (
    <VisualFrame id="k8s-dns-search">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="A pod in namespace shop looks up"
            options={NAMES.map((n) => ({ value: n, label: n }))}
            value={name}
            onChange={setName}
          />
          <Scene still={reducedMotion}>
            <Place name="Names that are tried, in order" stack>
              {tried.map((t, i) => (
                <Token
                  key={t.name}
                  id={`try-${i}`}
                  rev={t.name}
                  {...(t.answer
                    ? { state: 'active' as const, word: t.answer }
                    : { state: 'failed' as const, word: 'NXDOMAIN' })}
                >
                  {t.name}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {name.endsWith('.')
              ? 'The dot at the end says that the name is complete, so one lookup is enough.'
              : tried.length === 1
                ? 'The first suffix is the namespace of the pod, and it fits at once.'
                : `${tried.length} names were tried before one was found. The name has fewer than 5 dots, so the suffixes come first.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
