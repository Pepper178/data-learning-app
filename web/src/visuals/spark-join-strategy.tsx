import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { EXECUTORS, formatMb } from './models/spark-cluster'
import { keyName } from './models/spark-hash'
import {
  asksNow,
  BROADCAST_LIMIT_MB,
  broadcastFailure,
  code,
  copiesMachine,
  cost,
  EXECUTOR_COUNT,
  formatBytes,
  GROWTH,
  joined,
  joinMachine,
  loopMatches,
  mergeMachine,
  MINIMUMS,
  ORDERS,
  orderRows,
  PAYMENTS,
  pick,
  placeOf,
  prediction,
  smallRows,
  SORTED_CUSTOMERS,
  SORTED_ORDERS,
  TABLE_MB,
  type CopiesEvent,
  type CopiesState,
  type Hint,
  type JoinConfig,
  type JoinState,
  type MergeState,
  type Table,
} from './models/spark-join-strategy'
import { Segment } from './spark-parts'

const TABLES = [
  { value: 'vip_customers', label: 'vip_customers, 5 MB' },
  { value: 'active_customers', label: 'active_customers, 6 GB' },
  { value: 'customers', label: 'customers, 40 GB' },
] as const
const HINTS = [
  { value: 'none', label: 'None' },
  { value: 'BROADCAST', label: 'BROADCAST' },
  { value: 'SHUFFLE_HASH', label: 'SHUFFLE_HASH' },
] as const

export default function SparkJoinStrategy() {
  const [table, setTable] = useState<Table>('vip_customers')
  const [hint, setHint] = useState<Hint>('none')
  const [duplicate, setDuplicate] = useState(false)
  const config = useMemo(() => ({ table, hint, duplicate }), [table, hint, duplicate])
  return (
    <VisualFrame id="spark-join-strategy">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="orders, 2 TB, joins with"
              options={TABLES}
              value={table}
              onChange={setTable}
            />
            <Choice label="Hint" options={HINTS} value={hint} onChange={setHint} />
            <Toggle label="c12 is in it twice" pressed={duplicate} onChange={setDuplicate} />
          </div>
          <JoinSim key={`${table} ${hint} ${duplicate}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function JoinSim({ config, still }: { config: JoinConfig; still: boolean }) {
  const machine = useMemo(() => joinMachine(config), [config])
  const sim = useSim(machine)
  const s = sim.state
  const panel = code(config)
  const price = cost(config)
  const question = prediction(config)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The query and its physical plan"
            lines={panel.lines}
            current={panel.current}
          />
          <div className="readouts">
            <Readout
              value={formatBytes(price.shuffledMb)}
              label="shuffled"
              tone={price.shuffledMb === 0 ? 'good' : 'bad'}
            />
            <Readout
              value={formatBytes(price.broadcastMb)}
              label={`broadcast to ${EXECUTOR_COUNT} executors`}
            />
            <Readout
              value={formatBytes(price.tableMb)}
              label="in one hash table"
              tone={s.phase === 'failed' ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">
            Example data. The scene shows 2 of {EXECUTOR_COUNT} executors and one task on each; the
            sizes are for the whole join.
          </p>
        </>
      }
    >
      <JoinScene config={config} state={s} still={still} />
      <SimPlayer sim={sim} />
      {asksNow(config, s) && (
        <Predict
          {...question}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.phase === 'done'}
        />
      )}
    </SimColumns>
  )
}

/** Where every row is, from the scan to the joined result. */
function JoinScene({
  config,
  state: { phase },
  still,
}: {
  config: JoinConfig
  state: JoinState
  still: boolean
}) {
  const strategy = pick(TABLE_MB[config.table], config.hint)
  const broadcast = strategy === 'BroadcastHashJoin'
  const small = smallRows(config.duplicate)
  const results = joined(config)
  const byKey = strategy === 'SortMergeJoin' && (phase === 'sorted' || phase === 'done')
  const moved = !broadcast && phase !== 'scan'
  const copied = phase === 'broadcast' || (broadcast && phase === 'done')
  const tooBig = TABLE_MB[config.table] > BROADCAST_LIMIT_MB
  const collected = phase === 'collected' || copied || (phase === 'failed' && !tooBig)
  const memoryName = !broadcast && strategy === 'SortMergeJoin' ? 'sorted rows' : 'hash table'
  const sort = <T extends { key: number }>(rows: readonly T[]) =>
    byKey ? rows.toSorted((a, b) => a.key - b.key) : rows

  return (
    <Scene still={still}>
      <div className="boxes">
        <Place name={`Table ${config.table}`} kind="store" empty="all rows shuffled">
          {!moved &&
            small.map((r) => (
              <Token key={r.id} id={r.id}>
                {r.id}
              </Token>
            ))}
        </Place>
        {broadcast && (
          <Place
            name="Driver"
            kind="process"
            empty="holds no rows"
            {...(phase === 'failed' && tooBig
              ? { state: 'failed' as const, word: 'too big' }
              : phase === 'collected'
                ? { state: 'active' as const, word: 'collects' }
                : {})}
          >
            {collected &&
              small.map((r) => (
                <Token key={r.id} id={`driver ${r.id}`} from={r.id}>
                  {r.id}
                </Token>
              ))}
          </Place>
        )}
      </div>
      <div className="boxes">
        {EXECUTORS.map((name, e) => {
          const out =
            phase === 'failed' && !tooBig ? { state: 'failed' as const, word: 'out of memory' } : {}
          const orders = moved ? orderRows.filter((o) => placeOf(o.key) === e) : (ORDERS[e] ?? [])
          return (
            <Place key={name} name={`${name}: orders`} kind="process" {...out}>
              {sort(orders).map((o) => (
                <Token key={o.id} id={o.id}>
                  {o.id} · {keyName(o.key)}
                </Token>
              ))}
            </Place>
          )
        })}
      </div>
      <div className="boxes">
        {EXECUTORS.map((name, e) => {
          const mine = broadcast ? (copied ? small : []) : small.filter((r) => placeOf(r.key) === e)
          return (
            <Place
              key={name}
              name={`${name}: ${phase === 'shuffled' ? 'fetched rows' : memoryName}`}
              empty={broadcast ? 'no copy yet' : 'no rows yet'}
              {...(phase === 'built' || phase === 'broadcast' || phase === 'sorted'
                ? { state: 'active' as const, word: phase === 'sorted' ? 'sorted' : 'in memory' }
                : {})}
            >
              {(moved || copied) &&
                sort(mine).map((r) => (
                  <Token
                    key={r.id}
                    id={broadcast ? `${r.id} on ${e}` : r.id}
                    from={`driver ${r.id}`}
                  >
                    {r.id}
                  </Token>
                ))}
            </Place>
          )
        })}
      </div>
      <Place name="Joined rows" empty="no pair matched yet">
        {phase === 'done' &&
          results.map((r) => (
            <Token key={r.id} id={r.id} from={r.order.id}>
              {r.id}
            </Token>
          ))}
      </Place>
    </Scene>
  )
}

// Small views for the Learn steps.

const BROADCAST: JoinConfig = { table: 'vip_customers', hint: 'none', duplicate: false }
const broadcastMachine = {
  ...joinMachine(BROADCAST, false),
  intro:
    'orders is 2 TB and vip_customers is 5 MB. Move the small table, and check that no order ever changes place.',
}

/** Learn step 1: the small table travels, the big one stays. */
export function SparkBroadcastJoin() {
  const sim = useSim(broadcastMachine)
  const at = (phase: JoinState['phase']) => sim.state.phase === phase
  return (
    <VisualFrame id="spark-broadcast-join">
      {({ reducedMotion }) => (
        <>
          <JoinScene config={BROADCAST} state={sim.state} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Run the join"
            actions={[
              { label: 'Driver collects', event: { type: 'go' }, when: at('scan') },
              { label: 'Send copies', event: { type: 'go' }, when: at('collected') },
              { label: 'Look up each order', event: { type: 'go' }, when: at('broadcast') },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: two sorted lists, two pointers. */
export function SparkSortMergeWalk() {
  const sim = useSim(mergeMachine)
  const s = sim.state
  const list = (keys: readonly number[], at: number, name: string) => (
    <Place name={name} stack>
      {keys.map((k, i) => (
        <Token
          key={i}
          id={`${name} ${i}`}
          {...(i === at
            ? { state: 'active' as const, word: 'pointer' }
            : i < at
              ? { state: 'stale' as const, word: 'done' }
              : {})}
        >
          {keyName(k)}
        </Token>
      ))}
    </Place>
  )
  return (
    <VisualFrame id="spark-sort-merge-walk">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              {list(SORTED_ORDERS, s.order, 'orders, sorted')}
              {list(SORTED_CUSTOMERS, s.customer, 'customers, sorted')}
              <Place name="Joined rows" stack empty="none yet">
                {s.matched.map((i) => (
                  <Token key={i} id={`match ${i}`} from={`orders, sorted ${i}`}>
                    order of {keyName(SORTED_ORDERS[i] ?? 0)}
                  </Token>
                ))}
              </Place>
            </div>
          </Scene>
          <MiniSim<MergeState, 'compare'>
            sim={sim}
            label="Walk down both lists"
            actions={[{ label: 'Compare the two keys', event: 'compare' }]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const CONDITIONS = [
  { value: 'range', label: 'amount > min_amount' },
  { value: 'equal', label: 'merchant_id = merchant_id' },
] as const

/** Learn step 3: without an equality there is no place to look a key up. */
export function SparkLoopJoin() {
  const [condition, setCondition] = useState<'range' | 'equal'>('range')
  const loop = condition === 'range'
  return (
    <VisualFrame id="spark-loop-join">
      {() => (
        <>
          <Choice
            label="Join condition"
            options={CONDITIONS}
            value={condition}
            onChange={setCondition}
          />
          <div className="scene">
            <Place
              name={loop ? 'BroadcastNestedLoopJoin' : 'Hash join'}
              word={loop ? 'every pair is tested' : 'one lookup per payment'}
              stack
            >
              {PAYMENTS.map((amount, i) => (
                <Token
                  key={amount}
                  id={`payment ${i}`}
                  word={loop ? `${MINIMUMS.length} tests, ${loopMatches(amount)} true` : '1 lookup'}
                >
                  payment {amount} ${' '}
                  {loop ? (
                    MINIMUMS.map((min) => (
                      <Segment key={min} on={amount > min}>
                        &gt; {min}?
                      </Segment>
                    ))
                  ) : (
                    <Segment on>merchant m{(i % MINIMUMS.length) + 1}</Segment>
                  )}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {loop
              ? `${PAYMENTS.length} payments × ${MINIMUMS.length} merchants = ${PAYMENTS.length * MINIMUMS.length} tests. With 100 million payments and 10,000 merchants it is 1 trillion.`
              : `${PAYMENTS.length} payments, ${PAYMENTS.length} lookups. With 100 million payments it is 100 million, however many merchants there are.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: the hint stays the same while the table grows. */
export function SparkJoinHints() {
  const [index, setIndex] = useState(0)
  const { year, mb } = GROWTH[index] ?? GROWTH[0]
  const failure = broadcastFailure(mb)
  const strategy = pick(mb, 'none')
  return (
    <VisualFrame id="spark-join-hints">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Year of the nightly run"
              min={0}
              max={GROWTH.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => String(GROWTH[i]?.year ?? '')}
            />
          </div>
          <div className="boxes">
            <Place
              name="With F.broadcast()"
              stack
              {...(failure
                ? { state: 'failed' as const, word: 'job fails' }
                : { word: 'job runs' })}
            >
              <Token id="hinted">broadcast hash join</Token>
              <Token id="hinted-memory">each executor holds {formatMb(mb)}</Token>
            </Place>
            <Place name="Without a hint" stack word="job runs">
              <Token id="free">
                {strategy === 'SortMergeJoin' ? 'sort-merge join' : 'broadcast hash join'}
              </Token>
              <Token id="free-memory">spills to disk when it must</Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {year}: merchants_active is {formatMb(mb)}.{' '}
            {failure ??
              `The hint works and saves the shuffle of the big side. Nothing warns you that the table is growing.`}
          </p>
          <p className="viz__note">
            Example: an executor has 4 GB for the hash table. AQE may also choose broadcast by
            itself when the measured size is small enough.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: matches multiply. */
export function SparkDuplicateKeys() {
  const sim = useSim(copiesMachine)
  const s = sim.state
  const names = (letter: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${letter}${i + 1}`)
  const orders = names('o', s.orders)
  const payments = names('p', s.payments)
  return (
    <VisualFrame id="spark-duplicate-keys">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="orders of c12">
                {orders.map((o) => (
                  <Token key={o} id={o}>
                    {o}
                  </Token>
                ))}
              </Place>
              <Place name="payments of c12">
                {payments.map((p) => (
                  <Token key={p} id={p}>
                    {p}
                  </Token>
                ))}
              </Place>
            </div>
            <Place name="Joined on customer_id" word={`${s.orders * s.payments} rows`}>
              {orders.flatMap((o) =>
                payments.map((p) => (
                  <Token key={`${o} ${p}`} id={`${o} ${p}`} from={o}>
                    {o} + {p}
                  </Token>
                )),
              )}
            </Place>
          </Scene>
          <MiniSim<CopiesState, CopiesEvent>
            sim={sim}
            label="Customer c12 is active"
            actions={[
              { label: 'One more order', event: 'order' },
              { label: 'One more payment', event: 'payment' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
