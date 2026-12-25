import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  ANALYZE_THRESHOLD,
  CODE,
  currentLines,
  JOINS,
  joinSeconds,
  machine,
  num,
  percent,
  seconds,
  stale,
  type PlanState,
} from './models/pg-plan-estimates'
import {
  CITY,
  EXPLAIN,
  geo,
  hashNode,
  merchantEstimate,
  merchantRows,
  NODES,
  ownMs,
  sortNode,
  TARGETS,
  totalMs,
  trace,
  TRACE,
  traceRows,
  WORK_MEM_MB,
  type NodeId,
} from './models/pg-plan-views'
import {
  cheapest,
  hashJoinCost,
  mergeJoinCost,
  nestedLoopCost,
  ORDERS,
} from './models/pg-planner-cost'

const NEXT_PHASE = {
  estimated: 'Compare the costs',
  planned: 'Execute the plan',
  done: 'Run the query again',
} as const

function PlannerScene({ s, still }: { s: PlanState; still: boolean }) {
  const q = s.query
  const done = q?.phase === 'done'
  const costed = q !== null && q.phase !== 'estimated'
  return (
    <Scene still={still}>
      <p className="viz__stage">Disk · the table, and what is known about it</p>
      <div className="boxes">
        <Place name="Table orders" kind="store">
          <Token id="rows" rev={s.refunded}>
            {num(s.refunded)} refunded of {num(ORDERS.rows)}
          </Token>
        </Place>
        <Place
          name="pg_stats"
          kind="store"
          {...(stale(s) && { state: 'waiting', word: 'out of date' })}
        >
          <Token id="mcv" rev={s.sampled} from="rows">
            refunded: {percent(s)} of rows
          </Token>
        </Place>
      </div>
      <p className="viz__stage">Planner · reads statistics, not the table</p>
      <div className="boxes">
        <Place
          name="1. Row estimate"
          empty="no query yet"
          {...(q?.phase === 'estimated' && { state: 'active', word: 'estimates' })}
        >
          {q && (
            <Token id="estimate" rev={`${s.runs.length} ${q.estimate}`} from="mcv">
              {num(q.estimate)} refunded orders
            </Token>
          )}
        </Place>
        <Place
          name="2. Cost of each join"
          stack
          empty="waits for the estimate"
          {...(q?.phase === 'planned' && { state: 'active', word: 'chooses' })}
        >
          {costed &&
            JOINS.map((join) => (
              <Token
                key={join}
                id={`cost-${join}`}
                rev={q.costs[join]}
                {...(join === q.join && { state: 'active', word: 'cheaper' })}
              >
                {join}: {num(q.costs[join])}
              </Token>
            ))}
        </Place>
      </div>
      <p className="viz__stage">Executor · meets the real rows</p>
      <Place
        name="3. Plan with actual rows"
        kind="process"
        stack
        empty="nothing executed"
        {...(done && { state: 'active', word: `ran ${seconds(joinSeconds(q.join, s.refunded))}` })}
      >
        {done && (
          <>
            <Token id="node-join" rev={s.runs.length}>
              {q.join}
            </Token>
            <Token
              id="node-orders"
              rev={s.runs.length}
              {...(Math.max(q.estimate, s.refunded) / Math.min(q.estimate, s.refunded) >= 10 && {
                state: 'failed' as const,
                word: 'estimate far off',
              })}
            >
              → orders: rows={num(q.estimate)}, actual rows={num(s.refunded)}
            </Token>
            <Token id="node-customers" rev={s.runs.length}>
              {q.join === 'Nested Loop'
                ? `→ Index Scan on customers: loops=${num(s.refunded)}`
                : '→ Seq Scan on customers: loops=1'}
            </Token>
          </>
        )}
      </Place>
    </Scene>
  )
}

function facts(s: PlanState): Fact[] {
  return [
    { name: 'Rows ANALYZE sampled', value: '30,000' },
    { name: 'of them refunded', value: num(s.sampled) },
    { name: 'n_mod_since_analyze', value: num(s.modified) },
    { name: 'Autovacuum analyzes above', value: num(ANALYZE_THRESHOLD) },
  ]
}

export default function PgPlanEstimates() {
  const sim = useSim(machine)
  const s = sim.state
  const busy = s.query !== null && s.query.phase !== 'done'

  return (
    <VisualFrame id="pg-plan-estimates">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="What runs" lines={CODE} current={currentLines(sim.event)} />
              <Inspector
                label="Statistics of orders"
                facts={facts(s)}
                before={sim.before && facts(sim.before)}
              />
              {s.runs.length > 0 && (
                <div className="table-wrap">
                  <table className="table">
                    <caption className="viz__stage">Runs so far</caption>
                    <thead>
                      <tr>
                        <th scope="col">Estimate</th>
                        <th scope="col">Join</th>
                        <th scope="col">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.runs.slice(-4).map((r, i) => (
                        <tr key={i}>
                          <td>{num(r.estimate)}</td>
                          <td>{r.join}</td>
                          <td>{seconds(r.seconds)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="viz__note">
                Costs follow the planner’s formulas for example tables, for the join only. They have
                no unit. Times are examples for a slow network disk.
              </p>
            </>
          }
        >
          <PlannerScene s={s} still={reducedMotion} />
          <SimPlayer sim={sim} />

          {s.question && (
            <Predict
              question={`the table has ${num(s.refunded)} refunded orders. Which join will the planner choose?`}
              options={JOINS}
              answer={s.question.answer}
              prediction={s.question.prediction}
              onPredict={(value) => sim.send({ type: 'predict', value })}
              revealed={s.question.revealed}
              why={s.question.why}
            />
          )}

          <SimActions
            sim={sim}
            label="The query"
            actions={[
              {
                label: s.query ? NEXT_PHASE[s.query.phase] : 'Plan the query',
                event: { type: 'query' },
              },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it: change the data"
            actions={[
              { label: 'Bulk fix: refund 2 million', event: { type: 'fix' } },
              { label: 'Undo the fix', event: { type: 'undo' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Refresh the statistics"
            actions={[
              { label: 'ANALYZE orders', event: { type: 'analyze' } },
              { label: 'Autovacuum checks', event: { type: 'autovacuum' }, when: !busy },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const NODE_IDS: readonly NodeId[] = ['join', 'orders', 'customers']

const ms = (n: number) => `${num(n / 1000)} s`

export function PgExplainLoops() {
  const [id, setId] = useState<NodeId>('join')
  const node = NODES[id]
  return (
    <VisualFrame id="pg-explain-loops">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Read one node"
              options={NODE_IDS.map((value) => ({ value, label: NODES[value].label }))}
              value={id}
              onChange={setId}
            />
          </div>
          <CodePanel
            label="EXPLAIN ANALYZE, folded, costs left out"
            lines={EXPLAIN}
            current={node.lines}
          />
          <div className="readouts">
            <Readout value={ms(totalMs(id))} label="whole time: time × loops" />
            <Readout value={ms(ownMs(id))} label="in the node itself, without its children" />
          </div>
          <p className="viz__note" aria-live="polite">
            {node.children.length > 0
              ? `31 s includes both children: 31 − 6 − 22 = 3 s.`
              : node.loops > 1
                ? `0.011 ms looks like nothing, but it is per loop: 0.011 ms × ${num(node.loops)} = 22 s. This is the slowest part.`
                : 'It ran once, so the printed time is the whole time.'}{' '}
            Example output.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const TARGET_OPTIONS = TARGETS.map((t) => ({ value: String(t), label: String(t) }))
const RANKS = [1, 30, 300] as const

export function PgStatsTarget() {
  const [target, setTarget] = useState('100')
  return (
    <VisualFrame id="pg-stats-target">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Statistics target of merchant_id"
              options={TARGET_OPTIONS}
              value={target}
              onChange={setTarget}
            />
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Merchant</th>
                  <th scope="col">In the MCV list?</th>
                  <th scope="col">Estimate</th>
                  <th scope="col">Real rows</th>
                </tr>
              </thead>
              <tbody>
                {RANKS.map((rank) => {
                  const e = merchantEstimate(rank, Number(target))
                  return (
                    <tr key={rank}>
                      <th scope="row">No. {rank}</th>
                      <td>{e.listed ? 'yes' : 'no'}</td>
                      <td>
                        <strong>{num(e.rows)}</strong>
                      </td>
                      <td>{num(merchantRows(rank))}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="stepper__caption" aria-live="polite">
            ANALYZE samples {num(300 * Number(target))} rows and keeps up to {target} most common
            merchants with their frequency. All the others share one average.
          </p>
          <p className="viz__note">
            Example: 20 million orders, 5,000 merchants, numbered by size. Sampling noise is left
            out.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

export function PgEstimateErrors() {
  const sim = useSim(trace)
  const s = sim.state
  const { estimate, actual } = traceRows(s)
  return (
    <VisualFrame id="pg-estimate-errors">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Plan, top node first" stack>
              {TRACE.map((node, i) => (
                <Token
                  key={node.name}
                  id={node.name}
                  rev={estimate}
                  {...(i > s.at
                    ? { word: 'not checked' }
                    : s.fresh
                      ? ({ state: 'active', word: 'about right' } as const)
                      : ({ state: 'failed', word: 'off by 1,000×' } as const))}
                >
                  {'→ '.repeat(Math.min(i, 1))}
                  {node.name}
                  {i <= s.at && (
                    <>
                      <br />
                      rows={num(estimate)}, actual {num(actual)}
                    </>
                  )}
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'Check the node below', event: { type: 'down' as const } },
              { label: 'ANALYZE payments', event: { type: 'analyze' as const } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const OUTER = [100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000] as const

export function PgJoinCosts() {
  const [index, setIndex] = useState(1)
  const [indexed, setIndexed] = useState(true)
  const [sorted, setSorted] = useState(false)
  const outer = OUTER[index] ?? 100
  const costs = {
    'Nested Loop': nestedLoopCost(outer, indexed),
    'Hash Join': hashJoinCost(outer),
    'Merge Join': mergeJoinCost(outer, sorted, indexed),
  }
  const best = cheapest(costs)
  const work = {
    'Nested Loop': `${num(outer)} × ${indexed ? 'one index lookup' : 'the whole customers table'}`,
    'Hash Join': `hash ${num(outer)} orders, then read customers once`,
    'Merge Join': `${sorted ? '' : `sort ${num(outer)} orders, then `}walk ${indexed ? 'customers in key order' : 'a sorted copy of customers'}`,
  }
  return (
    <VisualFrame id="pg-join-costs">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Orders to join"
              min={0}
              max={OUTER.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => num(OUTER[i] ?? 0)}
            />
            <Toggle label="Index on customers.id" pressed={indexed} onChange={setIndexed} />
            <Toggle label="Orders already sorted" pressed={sorted} onChange={setSorted} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Planner compares" stack>
              {(Object.keys(costs) as (keyof typeof costs)[]).map((join) => (
                <Token
                  key={join}
                  id={join}
                  {...(join === best && { state: 'active', word: 'cheapest' })}
                >
                  <strong>
                    {join}: {num(costs[join])}
                  </strong>
                  <br />
                  {work[join]}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="visually-hidden" aria-live="polite">
            Cheapest: {best}
          </p>
          <p className="viz__note">
            Costs from the planner’s formulas for 10 million customers. They have no unit: only the
            comparison counts.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

export function PgExtendedStats() {
  const sim = useSim(geo)
  const s = sim.state
  return (
    <VisualFrame id="pg-extended-stats">
      {({ reducedMotion }) => (
        <>
          <CodePanel
            label="The query"
            lines={['SELECT * FROM customers', "WHERE city = 'Lyon'", "  AND country = 'FR';"]}
          />
          <Scene still={reducedMotion}>
            <Place name="Statistics" kind="store" stack>
              <Token id="city">city = Lyon: 3 % of rows</Token>
              <Token id="country">country = FR: 10 % of rows</Token>
              {s.created && (
                <Token
                  id="geo"
                  rev={String(s.built)}
                  {...(s.built
                    ? ({ state: 'new', word: 'filled' } as const)
                    : ({ state: 'waiting', word: 'empty' } as const))}
                >
                  customers_geo{s.built && ': (Lyon, FR) 3 %'}
                </Token>
              )}
            </Place>
            <Place name="Row estimate" empty="run EXPLAIN">
              {s.estimate !== null && (
                <Token id="estimate" rev={sim.history.length} from={s.built ? 'geo' : 'city'}>
                  rows={num(s.estimate)}, real {num(CITY.rows * CITY.city)}
                </Token>
              )}
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Run"
            actions={[
              { label: 'EXPLAIN', event: { type: 'explain' as const } },
              { label: 'CREATE STATISTICS', event: { type: 'create' as const } },
              { label: 'ANALYZE customers', event: { type: 'analyze' as const } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const size = (mb: number) => (mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`)

export function PgWorkMem() {
  const [index, setIndex] = useState(0)
  const workMem = WORK_MEM_MB[index] ?? 4
  const sort = sortNode(workMem)
  const hash = hashNode(workMem)
  return (
    <VisualFrame id="pg-work-mem">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="work_mem"
              min={0}
              max={WORK_MEM_MB.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => size(WORK_MEM_MB[i] ?? 0)}
            />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes">
              {[
                { name: 'Sort node', limit: workMem, ...sort },
                { name: 'Hash node', limit: workMem * 2, ...hash },
              ].map((n) => (
                <Place
                  key={n.name}
                  name={n.name}
                  {...(n.spills
                    ? ({ state: 'waiting', word: 'uses temp files' } as const)
                    : ({ state: 'active', word: 'in memory' } as const))}
                >
                  <Token id={n.name}>
                    {n.lines[0]}
                    <br />
                    {n.lines[1]}
                    <br />
                    may use {size(n.limit)}
                  </Token>
                </Place>
              ))}
            </div>
          </Scene>
          <div className="readouts">
            <Readout
              value={size(workMem * 100)}
              label="if set server-wide and 100 connections each run one such sort"
              tone={workMem * 100 > 16 * 1024 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="visually-hidden" aria-live="polite">
            Sort {sort.spills ? 'spills to disk' : 'fits in memory'}, hash{' '}
            {hash.spills ? 'spills to disk' : 'fits in memory'}.
          </p>
          <p className="viz__note">
            Example inputs on a server with 16 GB of RAM. The hash node may use twice work_mem,
            because hash_mem_multiplier is 2.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
