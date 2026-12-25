import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  clusterMachine,
  formatMb,
  plural,
  type ClusterConfig,
  type ClusterEvent,
  type ClusterState,
} from './models/spark-cluster'
import { keyName, partitionOf } from './models/spark-hash'
import {
  code,
  CORES,
  CUSTOMERS_MB,
  customersReadMb,
  FIXES,
  formatSeconds,
  HOT_KEY,
  hotPartitions,
  ORDERS_MB,
  prediction,
  ROWS,
  SALT_ROWS,
  SALT_STEPS,
  salted,
  SALTS,
  sizes,
  skewMachine,
  STAGE_TASKS,
  SUMMARIES,
  tasksOf,
  timing,
  VERDICTS,
  WAVE_CORES,
  waves,
  type Fix,
  type Job,
  type SkewConfig,
  type SkewState,
  type StageKind,
} from './models/spark-skew-sim'
import { Driver, Executors, LocalDisks, Output, Segment } from './spark-parts'

const FIX_CHOICE = [
  { value: 'none', label: 'No fix' },
  { value: 'aqe', label: 'AQE skew join' },
  { value: 'salt', label: `Salt, N = ${SALTS}` },
] as const

export default function SparkSkewSim() {
  const [share, setShare] = useState(40)
  const [fix, setFix] = useState<Fix>('none')
  const config = useMemo(() => ({ share, fix }), [share, fix])
  return (
    <VisualFrame id="spark-skew-sim">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Rows on the hottest key"
              min={1}
              max={90}
              value={share}
              onChange={setShare}
              format={(v) => `${v}%`}
            />
            <Choice label="Fix" options={FIX_CHOICE} value={fix} onChange={setFix} />
          </div>
          <Skew key={`${share} ${fix}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Skew({ config: c, still }: { config: SkewConfig; still: boolean }) {
  const machine = useMemo(() => skewMachine(c), [c])
  const sim = useSim(machine)
  const s = sim.state
  const tasks = useMemo(() => tasksOf(c), [c])
  const time = useMemo(() => timing(tasks), [tasks])
  const planned = s.phase !== 'read' && s.phase !== 'measured'
  const over = s.phase === 'done' || s.phase === 'failed'
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label={c.fix === 'salt' ? 'job.py' : 'The setting and the job'}
            lines={code(c)}
            current={c.fix === 'aqe' && s.phase === 'planned' ? [1, 2] : []}
          />
          <div className="readouts">
            <Readout value={planned ? String(tasks.length) : '–'} label="join tasks" />
            <Readout
              value={planned ? formatMb(Math.max(...tasks.map((t) => t.mb))) : '–'}
              label="in the biggest task"
              tone={!planned ? 'neutral' : time.stragglers.length > 0 ? 'bad' : 'good'}
            />
            <Readout
              value={
                s.phase === 'failed'
                  ? 'job failed'
                  : over
                    ? formatSeconds(time.stage + s.lost)
                    : '–'
              }
              label="stage time"
              tone={!over ? 'neutral' : time.stragglers.length > 0 ? 'bad' : 'good'}
            />
            <Readout
              value={planned ? formatMb(customersReadMb(c)) : '–'}
              label="of customers read by the tasks"
            />
          </div>
          <p className="viz__note">
            Example: a task reads 50 MB per second, and all other customers are spread evenly. The
            salt runs with AQE off here, to show what it does alone; in a real job both can help.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Rows config={c} shuffled={s.phase !== 'read'} />
        <Partitions config={c} state={s} />
        <Tasks config={c} state={s} />
      </Scene>
      <SimPlayer sim={sim} />
      {(s.phase === 'planned' || s.prediction !== undefined) && (
        <Predict
          {...prediction(c)}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={over}
        />
      )}
      <SimActions
        sim={sim}
        label="Break it"
        actions={[{ label: 'A big task runs out of memory', event: { type: 'fail' } }]}
      />
    </SimColumns>
  )
}

function Rows({ config: c, shuffled }: { config: SkewConfig; shuffled: boolean }) {
  const hot = (ORDERS_MB * c.share) / 100
  const salt = c.fix === 'salt' && shuffled
  return (
    <Place name="Rows to join" kind="store">
      <Token id="hot" rev={String(salt)}>
        orders of <strong>c{HOT_KEY}</strong> · {formatMb(hot)}
        {salt && <> with salt 0 to {SALTS - 1}</>}
      </Token>
      <Token id="rest">orders of all others · {formatMb(ORDERS_MB - hot)}</Token>
      <Token id="customers" rev={String(salt)} {...(salt && { state: 'new', word: 'copied' })}>
        customers · {salt && `${SALTS} × `}
        {formatMb(CUSTOMERS_MB)}
      </Token>
    </Place>
  )
}

function Partitions({ config: c, state: s }: { config: SkewConfig; state: SkewState }) {
  const all = sizes(c)
  const hot = hotPartitions(c)
  const normal = all.findIndex((_, p) => !hot.includes(p))
  return (
    <Place name="Shuffle partitions of orders" kind="store" empty="nothing shuffled yet">
      {s.phase !== 'read' && (
        <>
          {hot.map((p) => (
            <Token key={p} id={`p${p}`} from="hot">
              <strong>p{p}</strong> · {formatMb(all[p] ?? 0)}
            </Token>
          ))}
          <Token id="normal" from="rest">
            {all.length - hot.length} others · {formatMb(all[normal] ?? 0)} each
          </Token>
        </>
      )}
    </Place>
  )
}

/** Task times as bars. The scale is the hot task without a fix, so the fixes compare. */
function Tasks({ config: c, state: s }: { config: SkewConfig; state: SkewState }) {
  const tasks = tasksOf(c)
  const hot = hotPartitions(c)
  const big = tasks.filter((t) => hot.includes(t.partition))
  const normal = tasks.find((t) => !hot.includes(t.partition))
  const scale = timing(tasksOf({ ...c, fix: 'none' })).slowest
  const planned = s.phase !== 'read' && s.phase !== 'measured'
  const shown = big.slice(0, 3)
  const waiting = s.phase === 'waiting'
  const late = timing(tasks).stragglers.length
  const rows = [
    ...shown.map((t) => ({
      name: `p${t.partition}${t.part > 0 ? ` part ${t.part}` : ''}`,
      seconds: t.seconds,
      hot: late > 0,
    })),
    ...(big.length > shown.length && shown[2]
      ? [{ name: `${big.length - shown.length} more`, seconds: shown[2].seconds, hot: late > 0 }]
      : []),
    ...(normal
      ? [{ name: `${tasks.length - big.length} others`, seconds: normal.seconds, hot: false }]
      : []),
  ]
  const word =
    s.phase === 'planned'
      ? 'ready to start'
      : waiting
        ? `${CORES - late} of ${CORES} cores idle`
        : s.phase === 'failed'
          ? 'job failed'
          : 'all done'
  return (
    <Place
      name="Join tasks and how long each runs"
      kind="process"
      stack
      empty="not planned yet"
      {...(planned && { word })}
      {...(waiting && { state: 'waiting' as const })}
      {...(s.phase === 'failed' && { state: 'failed' as const })}
    >
      {planned && (
        <ol className="bars">
          {rows.map((r) => (
            <li key={r.name} className="bar-row">
              <span className="bar-row__name">{r.name}</span>
              <span className="bar-row__track" aria-hidden="true">
                <span
                  className={`bar-row__fill${r.hot ? ' is-hot' : ''}`}
                  style={{ width: `${Math.max(1, (r.seconds / scale) * 100).toFixed(1)}%` }}
                />
              </span>
              <span className="bar-row__value">{formatSeconds(r.seconds)}</span>
            </li>
          ))}
        </ol>
      )}
    </Place>
  )
}

// Small views for the Learn steps.

/** Learn step 1: one task per partition, in waves of free cores. */
export function SparkPartitionsTasks() {
  const [n, setN] = useState(7)
  const all = waves(n)
  const idle = WAVE_CORES - (all.at(-1)?.length ?? 0)
  return (
    <VisualFrame id="spark-partitions-tasks">
      {() => (
        <>
          <div className="controls">
            <Slider label="Partitions" min={1} max={12} value={n} onChange={setN} />
          </div>
          <div className="scene">
            {all.map((tasks, w) => (
              <Place key={w} name={`Wave ${w + 1} on ${WAVE_CORES} cores`} kind="process">
                {Array.from({ length: WAVE_CORES }, (_, core) => {
                  const task = tasks[core]
                  return task === undefined ? (
                    <Token key={core} id={`idle-${core}`} state="stale" word="idle">
                      core {core + 1}
                    </Token>
                  ) : (
                    <Token key={core} id={`task-${task}`}>
                      core {core + 1}: <strong>task {task}</strong> reads p{task}
                    </Token>
                  )
                })}
              </Place>
            ))}
          </div>
          <p className="stepper__caption" aria-live="polite">
            {plural(n, 'partition')}, {plural(n, 'task')}, {plural(all.length, 'wave')}.{' '}
            {idle === 0
              ? 'Every core has work in every wave.'
              : `${plural(idle, 'core')} ${idle === 1 ? 'has' : 'have'} nothing to do in the last wave.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const STAGES: ClusterConfig = {
  input: [
    ['VN', 'VN', 'SG'],
    ['SG', 'VN', 'TH'],
  ],
  partitions: 3,
  aqe: false,
  rowMb: 40,
  taskMemoryMb: 1_024,
}
const stages = clusterMachine(STAGES)

/** Learn step 2: map tasks write files, and only then the next stage fetches them. */
export function SparkStageShuffle() {
  const sim = useSim(stages)
  const parts = { config: STAGES, state: sim.state }
  const next = stages.next(sim.state)
  const label = next?.type === 'launch' ? 'Start the tasks' : 'Finish the tasks'
  return (
    <VisualFrame id="spark-stage-shuffle">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Driver {...parts} />
            <Executors {...parts} />
            <LocalDisks {...parts} />
            <Output {...parts} />
          </Scene>
          <MiniSim<ClusterState, ClusterEvent>
            sim={sim}
            label="Group orders by country"
            actions={[
              {
                label: next?.type === 'plan' ? 'Start stage 2' : label,
                event: next ?? { type: 'launch' },
              },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the clock runs on for one task only. */
export function SparkSkewTaskBars() {
  const [minute, setMinute] = useState(1)
  const running = STAGE_TASKS.filter((t) => t.minutes > minute)
  return (
    <VisualFrame id="spark-skew-task-bars">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Time since the stage started"
              min={0}
              max={6}
              value={minute}
              onChange={setMinute}
              format={(m) => `${m} min`}
            />
          </div>
          <div className="scene">
            <Place
              name="4 cores"
              kind="process"
              stack
              word={running.length > 0 ? `${running.length} busy` : 'stage done'}
            >
              {STAGE_TASKS.map((t, i) => (
                <Token
                  key={t.name}
                  id={t.name}
                  {...(running.includes(t)
                    ? { state: 'active' as const, word: 'runs' }
                    : running.length > 0
                      ? { state: 'stale' as const, word: 'done, core idle' }
                      : { word: 'done' })}
                >
                  core {i + 1}: <strong>{t.name}</strong> · {formatMb(t.mb)}
                </Token>
              ))}
            </Place>
            <Place name="Next stage" {...(running.length === 0 ? {} : { state: 'waiting' })}>
              <Token id="next">
                {running.length === 0 ? 'can start now' : 'cannot start: a task still runs'}
              </Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {minute === 0
              ? 'All 4 tasks start together.'
              : running.length > 0
                ? `Minute ${minute}: 3 tasks ended after 6 seconds. Their cores wait for task 0.`
                : 'Minute 6: task 0 is done, so the stage is done. It took as long as its slowest task.'}
          </p>
          <p className="viz__note">Example times.</p>
        </>
      )}
    </VisualFrame>
  )
}

const COUNTS = (['2', '4', '8'] as const).map((value) => ({ value, label: value }))

/** Learn step 4: more partitions spread the other keys, never one key. */
export function SparkHotKey() {
  const [value, setValue] = useState<'2' | '4' | '8'>('2')
  const n = Number(value)
  const hot = partitionOf(12, n)
  const inHot = ROWS.filter((k) => partitionOf(k, n) === hot).length
  return (
    <VisualFrame id="spark-hot-key">
      {({ reducedMotion }) => (
        <>
          <Choice label="Shuffle partitions" options={COUNTS} value={value} onChange={setValue} />
          <Scene still={reducedMotion}>
            <div className="boxes">
              {Array.from({ length: n }, (_, p) => {
                const rows = ROWS.map((key, i) => ({ key, i })).filter(
                  ({ key }) => partitionOf(key, n) === p,
                )
                return (
                  <Place key={p} name={`p${p}`} word={plural(rows.length, 'row')} empty="empty">
                    {rows.map(({ key, i }) => (
                      <Token
                        key={i}
                        id={`row-${i}`}
                        {...(key === 12 && { state: 'active' as const, word: 'hot' })}
                      >
                        {keyName(key)}
                      </Token>
                    ))}
                  </Place>
                )
              })}
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            With {n} partitions, all 6 rows of c12 are in p{hot}, which has {inHot} of 16 rows. The
            3 null keys stay together too, in p{partitionOf(null, n)}.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const KINDS = [
  { value: 'skewed', label: 'Stage 4' },
  { value: 'healthy', label: 'Stage 7' },
  { value: 'big', label: 'Stage 9' },
] as const

/** Learn step 5: how to read a task summary. */
export function SparkTaskSummary() {
  const [kind, setKind] = useState<StageKind>('skewed')
  const s = SUMMARIES[kind]
  return (
    <VisualFrame id="spark-task-summary">
      {() => (
        <>
          <Choice label="Open a stage" options={KINDS} value={kind} onChange={setKind} />
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {['Metric', 'Median', 'Max'].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.metric}>
                    <th scope="row">{r.metric}</th>
                    <td>{r.median}</td>
                    <td>
                      <Segment on={s.skewed}>{r.max}</Segment>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {s.text}
          </p>
          <p className="viz__note">Example numbers.</p>
        </>
      )}
    </VisualFrame>
  )
}

const JOBS = (Object.keys(VERDICTS) as Job[]).map((value) => ({
  value,
  label: VERDICTS[value].label,
}))

/** Learn step 6: the job decides which fix comes first. */
export function SparkSkewFixes() {
  const [job, setJob] = useState<Job>('small')
  const v = VERDICTS[job]
  return (
    <VisualFrame id="spark-skew-fixes">
      {() => (
        <>
          <Choice label="The skewed step" options={JOBS} value={job} onChange={setJob} />
          <div className="scene">
            <Place name="Fixes" stack>
              {FIXES.map((f) => (
                <Token
                  key={f}
                  id={f}
                  {...(f === v.first && { state: 'active' as const, word: 'try first' })}
                >
                  <strong>{f}</strong>: {v.fits[f]}
                </Token>
              ))}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {v.text}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 7: the salt splits the orders and copies the customer. */
export function SparkSalting() {
  const [index, setIndex] = useState(0)
  const n = SALT_STEPS[index] ?? 1
  const rows = salted(n)
  const parts = [...new Set(rows.map((r) => r.partition))]
  return (
    <VisualFrame id="spark-salting">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Salt values, N"
              min={0}
              max={SALT_STEPS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => String(SALT_STEPS[i] ?? 1)}
            />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes">
              {parts.map((p) => {
                const here = rows.filter((r) => r.partition === p)
                return (
                  <Place key={p} name={`p${p}`} word={plural(here.length, 'order')}>
                    {here.map((r) => (
                      <Token key={r.row} id={`order-${r.row}`}>
                        order {r.row + 1}: c12, {r.salt}
                      </Token>
                    ))}
                    {[...new Set(here.map((r) => r.salt))].map((salt) => (
                      <Token key={`c${salt}`} id={`copy-${salt}`} state="new" word="customer">
                        c12, {salt}
                      </Token>
                    ))}
                  </Place>
                )
              })}
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {n === 1
              ? `One salt value changes nothing: all ${SALT_ROWS} orders of c12 are in one partition.`
              : `Joining on (customer_id, salt) spreads ${SALT_ROWS} orders over ${plural(parts.length, 'partition')}. The customer row is there ${n} times, so every order finds its match.`}
          </p>
          <p className="viz__note">
            Only partitions with rows of c12 are shown, out of 200. rand() is replaced by 0, 1, 2 …
            in turn.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
