import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  asking,
  clusterMachine,
  CORES,
  formatMb,
  plural,
  reduces,
  spills,
  taskMb,
  type ClusterConfig,
} from './models/spark-cluster'
import { keyName, partitionOf } from './models/spark-hash'
import {
  code,
  config,
  CUSTOMERS,
  INPUT,
  measured,
  PARTITION_STEPS,
  prediction,
  replan,
  replanNote,
  reshapeMachine,
  scanPartitions,
  splitNote,
  TASK_MEMORY_MB,
  type Data,
  type InputKind,
  type Measured,
} from './models/spark-partition-sizing'
import { Driver, Executors, LocalDisks, Output, Segment } from './spark-parts'

const DATA = [
  { value: 'daily', label: 'Daily, 320 MB' },
  { value: 'backfill', label: 'Backfill, 16 GB' },
] as const
const STEPS = PARTITION_STEPS.map((n) => ({ value: String(n), label: String(n) }))

export default function SparkPartitionSizing() {
  const [data, setData] = useState<Data>('daily')
  const [partitions, setPartitions] = useState('16')
  const [aqe, setAqe] = useState(true)
  const c = useMemo(() => config(data, Number(partitions), aqe), [data, partitions, aqe])

  return (
    <VisualFrame id="spark-partition-sizing">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Shuffle data" options={DATA} value={data} onChange={setData} />
            <Choice
              label="Shuffle partitions"
              options={STEPS}
              value={partitions}
              onChange={setPartitions}
            />
            <Toggle label="AQE" pressed={aqe} onChange={setAqe} />
          </div>
          <Sizing key={`${data} ${partitions} ${aqe}`} config={c} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Sizing({ config: c, still }: { config: ClusterConfig; still: boolean }) {
  const machine = useMemo(() => clusterMachine(c), [c])
  const sim = useSim(machine)
  const s = sim.state
  const tasks = reduces(s)
  const over = tasks.filter((t) => spills(c, t)).length
  const question = prediction(c)
  const parts = { config: c, state: s }

  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The settings and the job"
            lines={code(c)}
            current={sim.event?.type === 'plan' ? [1, 2] : []}
          />
          <div className="readouts">
            <Readout value={s.planned ? String(tasks.length) : '–'} label="reduce tasks" />
            <Readout
              value={s.planned ? formatMb(Math.max(...tasks.map((t) => taskMb(c, t)))) : '–'}
              label="in the biggest task"
              tone={!s.planned ? 'neutral' : over > 0 ? 'bad' : 'good'}
            />
            <Readout value={String(s.waves)} label={`waves so far on ${CORES} cores`} />
            <Readout
              value={s.planned ? String(over) : '–'}
              label="tasks that spill"
              tone={!s.planned ? 'neutral' : over > 0 ? 'bad' : 'good'}
            />
          </div>
          <p className="viz__note">
            Example: c12 is the row of customer 12 and stands for {formatMb(c.rowMb)}. A task gets{' '}
            {formatMb(TASK_MEMORY_MB)} of memory. The partition numbers are Spark’s real hash of
            each id.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Driver {...parts} />
        <Executors {...parts} />
        <LocalDisks {...parts} />
        <Output {...parts} />
      </Scene>
      <SimPlayer sim={sim} />
      {asking(c, s) && (
        <Predict
          {...question}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.planned}
        />
      )}
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          { label: 'Lose executor 2', event: { type: 'lose' } },
          { label: 'Start a new executor', event: { type: 'join' } },
        ]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps.

const INPUTS = [
  { value: 'parquet', label: '1 Parquet file' },
  { value: 'gzip', label: '1 gzip file' },
  { value: 'small', label: '150 small files' },
] as const

/** Learn step 1: how files are cut and packed into scan partitions. */
export function SparkInputSplits() {
  const [kind, setKind] = useState<InputKind>('parquet')
  const input = INPUT[kind]
  return (
    <VisualFrame id="spark-input-splits">
      {() => (
        <>
          <Choice label="Input" options={INPUTS} value={kind} onChange={setKind} />
          <div className="scene">
            <Place name="Object storage" kind="store">
              <Token id="input">
                {input.count > 1 && `${input.count} × `}
                <strong>{input.name}</strong> · {input.mb} MB{input.count > 1 && ' each'}
              </Token>
            </Place>
            <Place name="Scan partitions, one task each">
              {scanPartitions(input).map((p, i) => (
                <Token key={i} id={`scan-${i}`}>
                  <strong>task {i}</strong> · {p.mb} MB
                  {input.count > 1 && ` in ${plural(p.files, 'file')}`}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {splitNote(kind)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FEW = PARTITION_STEPS.slice(0, 3).map((n) => ({ value: String(n), label: String(n) }))
const HASH_ROW_MB = 512

/** Learn step 2: the setting decides how many places the same rows are spread over. */
export function SparkHashPartitions() {
  const [value, setValue] = useState('2')
  const n = Number(value)
  const mb = (CUSTOMERS.length / n) * HASH_ROW_MB
  const spill = mb > TASK_MEMORY_MB
  return (
    <VisualFrame id="spark-hash-partitions">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="spark.sql.shuffle.partitions"
            options={FEW}
            value={value}
            onChange={setValue}
          />
          <Scene still={reducedMotion}>
            <div className="boxes">
              {Array.from({ length: n }, (_, p) => (
                <Place
                  key={p}
                  name={`p${p}`}
                  {...(spill
                    ? { state: 'failed', word: `${formatMb(mb)}, spills` }
                    : { word: formatMb(mb) })}
                >
                  {CUSTOMERS.filter((c) => partitionOf(c, n) === p).map((c) => (
                    <Token key={c} id={`row-${c}`}>
                      {keyName(c)}
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            The same 8 GB in {n} partitions: hash(customer_id) mod {n} picks the place of every row.
            Each task gets {formatMb(mb)}
            {spill
              ? `, more than the ${formatMb(TASK_MEMORY_MB)} it has.`
              : ', which fits in memory.'}
          </p>
          <p className="viz__note">
            Example: each row stands for 512 MB, and a task has {formatMb(TASK_MEMORY_MB)} of
            memory.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a shuffle deals rows out again; coalesce glues neighbours together. */
export function SparkCoalesce() {
  const sim = useSim(reshapeMachine)
  const s = sim.state
  return (
    <VisualFrame id="spark-coalesce">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Join stage"
              {...(s.op && {
                state: 'active' as const,
                word: s.moved ? 'then a shuffle' : 'same stage',
              })}
            >
              <Token id="join" rev={s.joinTasks}>
                the join runs as <strong>{plural(s.joinTasks, 'task')}</strong>
              </Token>
            </Place>
            <div className="boxes">
              {s.partitions.map((rows, p) => (
                <Place key={p} name={`Partition ${p}`} word={plural(rows.length, 'row')}>
                  {rows.map((r) => (
                    <Token key={r} id={`r${r}`}>
                      r{r}
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
          </Scene>
          <MiniSim
            sim={sim}
            label="Call one"
            actions={(['repartition(2)', 'coalesce(2)', 'coalesce(1)'] as const).map((op) => ({
              label: op,
              event: op,
            }))}
          />
        </>
      )}
    </VisualFrame>
  )
}

const CASES = [
  { value: 'small', label: 'All small' },
  { value: 'even', label: 'All too big' },
  { value: 'skew', label: 'One huge' },
  { value: 'dimension', label: 'Other side is tiny' },
] as const

/** Learn step 4: measured sizes in, a new plan out. */
export function SparkAqeReplan() {
  const [value, setValue] = useState<Measured>('small')
  const tasks = replan(value)
  return (
    <VisualFrame id="spark-aqe-replan">
      {() => (
        <>
          <Choice
            label="What the finished map stage measured"
            options={CASES}
            value={value}
            onChange={setValue}
          />
          <div className="scene">
            <Place name="Shuffle partitions, as measured">
              {measured(value).map((mb, p) => (
                <Token key={p} id={`size-${p}`} {...(mb > 256 && { word: 'big' })}>
                  p{p} · {formatMb(mb)}
                </Token>
              ))}
            </Place>
            <Place name="Tasks of the next stage, as run">
              {tasks.map((t) => (
                <Token key={t.name} id={t.name}>
                  <strong>{t.name}</strong> · {formatMb(t.mb)}
                </Token>
              ))}
              {tasks.length === 0 && (
                <Token id="broadcast" state="new" word="new plan">
                  <strong>BroadcastHashJoin</strong> instead of SortMergeJoin
                </Token>
              )}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {replanNote(value)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const CLICKS = [
  { id: 4, purchase: false },
  { id: 12, purchase: true },
  { id: 16, purchase: false },
  { id: 7, purchase: false },
  { id: 5, purchase: false },
  { id: 8, purchase: false },
] as const
const ORDERS = [12, 5, 8] as const
type FilterPlace = 'late' | 'early'
const FILTER_CODE: Record<FilterPlace, string[]> = {
  late: ['(clicks', '  .join(orders, "customer_id")', '  .filter(only_purchases))'],
  early: ['(clicks', '  .filter(only_purchases)', '  .join(orders, "customer_id"))'],
}

/** Learn step 5: the same result with fewer rows on the network. */
export function SparkFilterFirst() {
  const [place, setPlace] = useState<FilterPlace>('late')
  const crossing = CLICKS.filter((c) => place === 'late' || c.purchase)
  return (
    <VisualFrame id="spark-filter-first">
      {() => (
        <>
          <Choice
            label="Where the filter sits"
            options={[
              { value: 'late', label: 'After the join' },
              { value: 'early', label: 'Before the join' },
            ]}
            value={place}
            onChange={setPlace}
          />
          <CodePanel
            label="only_purchases: a nondeterministic UDF"
            lines={FILTER_CODE[place]}
            current={place === 'late' ? 2 : 1}
          />
          <div className="scene">
            <div className="boxes">
              <Place name="Scan of clicks">
                {CLICKS.map((c) => (
                  <Token
                    key={c.id}
                    id={`click-${c.id}`}
                    {...(!crossing.includes(c) && { state: 'stale', word: 'dropped' })}
                  >
                    {keyName(c.id)} {c.purchase ? 'purchase' : 'view'}
                  </Token>
                ))}
              </Place>
              <Place
                name="Shuffle"
                word={`${crossing.length + ORDERS.length} rows cross the network`}
              >
                <Token id="moved">
                  clicks{' '}
                  {crossing.map((c) => (
                    <Segment key={c.id}>{keyName(c.id)}</Segment>
                  ))}
                </Token>
                <Token id="orders">
                  orders{' '}
                  {ORDERS.map((c) => (
                    <Segment key={c}>{keyName(c)}</Segment>
                  ))}
                </Token>
              </Place>
              <Place name="Result">
                <Token id="result">c12 purchase, with its order</Token>
              </Place>
            </div>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {place === 'late'
              ? 'All 6 clicks are written, sent and read again, and then 5 of them are thrown away.'
              : 'The filter runs in the scan stage, so only 1 click crosses the network. The result is the same.'}
          </p>
          <p className="viz__note">
            Catalyst makes this move for you when it can. A filter that compares columns of both
            tables, or a UDF marked nondeterministic, stays above the join: check where the Filter
            sits in explain().
          </p>
        </>
      )}
    </VisualFrame>
  )
}
