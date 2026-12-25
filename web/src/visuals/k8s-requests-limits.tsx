import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  cpuGiven,
  heldGib,
  MACHINE,
  NODE,
  NODES,
  onNode,
  pressure,
  qos,
  requested,
  throttled,
  usedGib,
  type NodeName,
  type Pod,
  type State,
} from './models/k8s-requests-limits'
import {
  classOf,
  EVICT,
  excess,
  killed,
  LIMIT,
  paper,
  PAPER,
  PERIOD_MS,
  POOL,
  quota,
  refusal,
  RULE_NOTE,
  SPEC,
  type EvictEvent,
  type EvictState,
  type Rule,
  type Tenant,
} from './models/k8s-requests-views'
import { PredictOnce } from './predict-once'

interface BarProps {
  name: string
  part: number
  of: number
  value: string
  /** Too much: drawn in the failure colour. The text beside it says so too. */
  hot?: boolean
}

function Bar({ name, part, of, value, hot = false }: BarProps) {
  return (
    <div className="bar-row">
      <span className="bar-row__name">{name}</span>
      <span className="bar-row__track" aria-hidden="true">
        <span
          className={`bar-row__fill${hot ? ' is-hot' : ''}`}
          style={{ width: `${Math.min(100, (part / of) * 100)}%` }}
        />
      </span>
      <span className="bar-row__value">{value}</span>
    </div>
  )
}

function look(p: Pod): { state?: PartState; word: string } {
  if (p.status === 'new') return { state: 'waiting', word: 'waiting for the scheduler' }
  if (p.status === 'unschedulable') return { state: 'waiting', word: 'Pending: no node fits' }
  if (p.status === 'oom-killed') return { state: 'failed', word: 'OOMKilled, exit 137' }
  if (p.status === 'evicted') return { state: 'failed', word: 'Evicted' }
  if (throttled(p)) return { state: 'waiting', word: 'throttled' }
  return { word: p.restarts > 0 ? `Running, restarts ${p.restarts}` : 'Running' }
}

function PodToken({ p }: { p: Pod }) {
  return (
    <Token id={p.name} rev={`${p.status} ${p.wants.gib} ${p.wants.cpu}`} {...look(p)}>
      <strong>{p.name}</strong> · {qos(p.requests, p.limits)}
      <br />
      {p.requests ? `requests ${p.requests.gib}Gi` : 'requests nothing'}
      {p.limits && `, limit ${p.limits.gib}Gi`}
      {p.status === 'running' && `, uses ${heldGib(p)} GiB`}
      {p.status === 'running' && heldGib(p) < p.wants.gib && `, asks for ${p.wants.gib}`}
      {throttled(p) && (
        <>
          <br />
          wants {p.wants.cpu} CPU, gets {cpuGiven(p)}
        </>
      )}
    </Token>
  )
}

function NodeBox({ s, node }: { s: State; node: NodeName }) {
  const taken = requested(s, node)
  const used = usedGib(s, node)
  return (
    <Place
      name={node}
      kind="process"
      stack
      empty="no pods"
      {...(pressure(s) === node && { state: 'failed', word: 'MemoryPressure' })}
    >
      <Bar name="requested" part={taken.gib} of={NODE.gib} value={`${taken.gib} of ${NODE.gib}`} />
      <Bar
        name="really used"
        part={used}
        of={NODE.gib}
        value={`${used} of ${NODE.gib}`}
        hot={pressure(s) === node}
      />
      {onNode(s, node).map((p) => (
        <PodToken key={p.name} p={p} />
      ))}
    </Place>
  )
}

export default function K8sRequestsLimits() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const homeless = s.pods.filter((p) => p.node === null)
  return (
    <VisualFrame id="k8s-requests-limits">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="What the cluster shows, shortened" lines={s.output} current={0} />
              <div className="readouts">
                <Readout
                  value={String(s.pods.filter((p) => p.status === 'running').length)}
                  label="pods running"
                />
                <Readout
                  value={String(s.pods.filter((p) => p.status === 'unschedulable').length)}
                  label="pods Pending: no node fits"
                />
              </div>
              <p className="viz__note">
                Example values. Bars show memory in GiB. Each node also has {NODE.cpu} CPU to give.
                The kubelet here evicts below 2 GiB free; its default is 100 MiB.
              </p>
            </>
          }
        >
          <Scene still={reducedMotion}>
            <p className="viz__stage">API server · pods that are on no node</p>
            <Place name="Pods without a node" stack empty="none">
              {homeless.map((p) => (
                <PodToken key={p.name} p={p} />
              ))}
            </Place>
            <p className="viz__stage">Nodes · placed by requests, killed by real use</p>
            <div className="boxes boxes--3">
              {NODES.map((node) => (
                <NodeBox key={node} s={s} node={node} />
              ))}
            </div>
          </Scene>
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Break it"
            actions={[
              { label: 'Notebook fills the node', event: { type: 'fill' } },
              { label: 'spark-exec-1 needs 17 GiB', event: { type: 'exec-memory' } },
              { label: 'spark-exec-1 needs 6 CPU', event: { type: 'exec-cpu' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Fix it"
            actions={[{ label: 'Lower the trino-worker request', event: { type: 'resize' } }]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: over the CPU limit it waits, over the memory limit it dies. */
export function K8sLimitEffects() {
  const [threads, setThreads] = useState(8)
  const [gib, setGib] = useState(6)
  const { runsMs, pausedMs } = quota(threads)
  const dead = killed(gib)
  return (
    <VisualFrame id="k8s-limit-effects">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider label="Busy threads" min={1} max={10} value={threads} onChange={setThreads} />
            <Slider
              label="Memory it asks for"
              min={2}
              max={12}
              value={gib}
              onChange={setGib}
              format={(v) => `${v} GiB`}
            />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              <Place
                name={`CPU limit ${LIMIT.cpu}`}
                stack
                {...(!dead && pausedMs > 0 && { state: 'waiting', word: 'throttled' })}
                empty="no process left to run"
              >
                {!dead && [
                  <Bar
                    key="runs"
                    name="runs"
                    part={runsMs}
                    of={PERIOD_MS}
                    value={`${runsMs} ms`}
                  />,
                  <Bar
                    key="paused"
                    name="paused"
                    part={pausedMs}
                    of={PERIOD_MS}
                    value={`${pausedMs} ms`}
                  />,
                ]}
              </Place>
              <Place
                name={`Memory limit ${LIMIT.gib}Gi`}
                stack
                {...(dead && { state: 'failed', word: 'OOMKilled' })}
              >
                <Bar name="asks for" part={gib} of={LIMIT.gib} value={`${gib} GiB`} hot={dead} />
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {dead
              ? `${gib} GiB is over the limit, and memory in use cannot be paused. The kernel kills the process: exit code 137.`
              : pausedMs > 0
                ? `The limit allows ${LIMIT.cpu * PERIOD_MS} ms of CPU time in every ${PERIOD_MS} ms. ${threads} threads use that up in ${runsMs} ms, then all wait ${pausedMs} ms. The app is slow, but alive.`
                : `${threads === 1 ? '1 thread stays' : `${threads} threads stay`} within ${LIMIT.cpu} CPUs, so the app is never paused.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one number decides how many pods fit, and how full the node really is. */
export function K8sPaperFull() {
  const [index, setIndex] = useState<number>(PAPER.requests.length - 1)
  const request = PAPER.requests[index] ?? PAPER.requests[0]
  const p = paper(request)
  return (
    <VisualFrame id="k8s-paper-full">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="Memory request of each pod"
            min={0}
            max={PAPER.requests.length - 1}
            value={index}
            onChange={setIndex}
            format={(i) => `${PAPER.requests[i]}Gi`}
          />
          <Scene still={reducedMotion}>
            <Place
              name={`Node with ${PAPER.nodeGib} GiB`}
              kind="process"
              stack
              {...(p.short && { state: 'failed', word: 'out of memory' })}
            >
              <Bar
                name="requested"
                part={p.requested}
                of={PAPER.nodeGib}
                value={`${p.requested} GiB`}
              />
              <Bar
                name="really used"
                part={p.used}
                of={PAPER.nodeGib}
                value={`${p.used} GiB`}
                hot={p.short}
              />
              <div className="box__chips">
                {Array.from({ length: p.placed }, (_, i) => (
                  <Token key={i} id={`pod-${i}`}>
                    etl-{i}
                  </Token>
                ))}
              </div>
            </Place>
            <Place name="Pending" empty="none">
              {Array.from({ length: p.pending }, (_, i) => (
                <Token key={i} id={`pod-${p.placed + i}`} state="waiting" word="">
                  etl-{p.placed + i}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {p.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

function TenantToken({ t, gone }: { t: Tenant; gone?: boolean }) {
  const over = excess(t)
  return (
    <Token
      id={t.name}
      {...(gone
        ? { state: 'failed', word: 'Evicted' }
        : over > 0
          ? { state: 'waiting', word: `${over} GiB over its request` }
          : { word: 'within its request' })}
    >
      <strong>{t.name}</strong> · {classOf(t)}
      <br />
      requests {t.requests ? `${t.requests.gib}Gi` : 'nothing'}, uses {t.use} GiB
    </Token>
  )
}

/** Learn step 3: the excess over the request decides, and the class follows from it. */
export function K8sEvictionOrder() {
  const sim = useSim(EVICT)
  const { pods, evicted } = sim.state
  return (
    <VisualFrame id="k8s-eviction-order">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Node short of memory" kind="process" stack>
              {pods.map((t) => (
                <TenantToken key={t.name} t={t} />
              ))}
            </Place>
            {evicted.length > 0 && (
              <Place name="Evicted, first to last" stack>
                {evicted.map((t) => (
                  <TenantToken key={t.name} t={t} gone />
                ))}
              </Place>
            )}
          </Scene>
          <MiniSim<EvictState, EvictEvent>
            sim={sim}
            label="Kubelet"
            actions={[{ label: 'Evict one pod', event: { type: 'evict' } }]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const RULES: readonly { value: Rule; label: string }[] = [
  { value: 'none', label: 'Nothing' },
  { value: 'selector', label: 'nodeSelector' },
  { value: 'toleration', label: 'Toleration' },
  { value: 'both', label: 'Both' },
]

/** Learn step 4: every rule must pass before a node is a candidate. */
export function K8sNodeRules() {
  const [rule, setRule] = useState<Rule>('none')
  return (
    <VisualFrame id="k8s-node-rules">
      {({ reducedMotion }) => (
        <>
          <Choice label="The pod sets" options={RULES} value={rule} onChange={setRule} />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {POOL.map((node) => {
                const no = refusal(rule, node)
                return (
                  <Place
                    key={node.name}
                    name={node.name}
                    kind="process"
                    stack
                    {...(no ? { state: 'stale', word: no } : { state: 'active', word: 'may land' })}
                  >
                    <Token id={`${node.name}-label`}>label {node.label}</Token>
                    {node.tainted && (
                      <Token id={`${node.name}-taint`}>taint gpu=true:NoSchedule</Token>
                    )}
                  </Place>
                )
              })}
            </div>
          </Scene>
          <CodePanel label="Pod spec" lines={SPEC[rule]} />
          <p className="viz__note" aria-live="polite">
            {RULE_NOTE[rule]}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
