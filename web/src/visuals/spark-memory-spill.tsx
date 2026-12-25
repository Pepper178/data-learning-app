import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Legend, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { formatMb, plural } from './models/spark-cluster'
import {
  BLOCK_MB,
  CACHE_BLOCKS,
  cachedMb,
  cacheMinutes,
  code,
  COMPUTE_MIN,
  containerGb,
  CORE_CHOICES,
  executionMb,
  freeMb,
  HEAPS_GB,
  LAYOUTS,
  memoryMachine,
  NEED_MB,
  NODE_CORES,
  NODE_GB,
  OS_GB,
  overheadMb,
  prediction,
  protectedMb,
  RESERVED_MB,
  shareMb,
  spilledMb,
  spillLabel,
  spillMachine,
  TROUBLES,
  unified,
  user,
  type Layout,
  type MemoryConfig,
  type MemoryState,
  type OVERHEAD,
  type SortTask,
  type Trouble,
} from './models/spark-memory-spill'
import { Segment } from './spark-parts'

const HEAPS = HEAPS_GB.map((n) => ({ value: String(n), label: `${n} GB` }))
const CORES = CORE_CHOICES.map((n) => ({ value: String(n), label: String(n) }))

export default function SparkMemorySpill() {
  const [heap, setHeap] = useState('8')
  const [cores, setCores] = useState('4')
  const config = useMemo(() => ({ heapGb: Number(heap), cores: Number(cores) }), [heap, cores])
  return (
    <VisualFrame id="spark-memory-spill">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Executor heap" options={HEAPS} value={heap} onChange={setHeap} />
            <Choice label="Executor cores" options={CORES} value={cores} onChange={setCores} />
          </div>
          <Memory key={`${heap} ${cores}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Memory({ config: c, still }: { config: MemoryConfig; still: boolean }) {
  const machine = useMemo(() => memoryMachine(c), [c])
  const sim = useSim(machine)
  const s = sim.state
  const share = shareMb(c, s)
  const spilled = spilledMb(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="The settings and the job" lines={code(c)} />
          <div className="readouts">
            <Readout
              value={formatMb(share)}
              label="one task may hold"
              tone={share < NEED_MB ? 'bad' : 'good'}
            />
            <Readout
              value={formatMb(spilled)}
              label="spilled so far, all tasks"
              tone={spilled > 0 ? 'bad' : 'good'}
            />
            <Readout value={String(s.evicted)} label="cached blocks evicted" />
          </div>
          <p className="viz__note">
            Example sizes. A task asks for memory in pieces of 256 MB here. Evicted blocks go to
            local disk, because a cached DataFrame uses the level MEMORY_AND_DISK.
          </p>
        </>
      }
    >
      <HeapBar config={c} state={s} />
      <Scene still={still}>
        <Place name="Shared memory region" kind="process" stack word={formatMb(unified(c))}>
          {s.tasks.map((t, i) => (
            <Token
              key={i}
              id={`task ${i}`}
              {...(s.phase === 'done'
                ? { word: 'done' }
                : s.phase === 'merging'
                  ? { state: 'active' as const, word: 'merges next' }
                  : s.phase === 'sorting'
                    ? { state: 'active' as const, word: 'sorts' }
                    : {})}
            >
              <strong>task {i}</strong> · read {formatMb(t.read)}, holds {formatMb(t.held)}
            </Token>
          ))}
          <Token id="cached" {...(s.cached === 0 && { state: 'stale' as const, word: 'none' })}>
            cached customers{s.cached > 0 && ` · ${s.cached} blocks, ${formatMb(cachedMb(s))}`}
          </Token>
          <Token id="free">free · {formatMb(freeMb(c, s))}</Token>
        </Place>
        <Place name="Local disk" kind="store" stack empty="no runs, no blocks">
          {s.tasks.flatMap((t, i) =>
            t.runs.length > 0
              ? [
                  <Token
                    key={i}
                    id={`runs ${i}`}
                    from={`task ${i}`}
                    rev={t.runs.length}
                    {...(s.phase === 'done' && { word: 'merged' })}
                  >
                    <strong>task {i}</strong>: <Runs task={t} />
                  </Token>,
                ]
              : [],
          )}
          {s.onDisk > 0 && (
            <Token id="disk-blocks" from="cached" rev={s.onDisk}>
              {plural(s.onDisk, 'block')} of customers
            </Token>
          )}
        </Place>
      </Scene>
      <SimActions
        sim={sim}
        label="Cache"
        actions={[
          {
            label: `Cache customers, ${formatMb(CACHE_BLOCKS * BLOCK_MB)}`,
            event: { type: 'cache' },
          },
          { label: 'unpersist()', event: { type: 'unpersist' } },
        ]}
      />
      <SimPlayer sim={sim} />
      <Predict
        {...prediction(s)}
        prediction={s.prediction}
        onPredict={(value) => sim.send({ type: 'predict', value })}
        revealed={s.phase === 'done'}
      />
    </SimColumns>
  )
}

function Runs({ task }: { task: SortTask }) {
  return (
    <Segment>
      {plural(task.runs.length, 'run')} of {formatMb(task.runs[0] ?? 0)}
    </Segment>
  )
}

function HeapBar({ config: c, state: s }: { config: MemoryConfig; state: MemoryState }) {
  const parts = [
    { name: 'reserved', mb: RESERVED_MB, cls: 'sw-cat-4' },
    { name: 'user', mb: user(c), cls: 'sw-cat-1' },
    { name: 'cached', mb: cachedMb(s), cls: 'sw-cat-2' },
    { name: 'tasks', mb: executionMb(s), cls: 'sw-cat-3' },
    { name: 'free', mb: freeMb(c, s), cls: 'sw-off' },
  ].filter((p) => p.mb > 0)
  return (
    <>
      <p className="viz__stage">The heap, {c.heapGb} GB</p>
      <div className="memory-bar" aria-hidden="true">
        {parts.map((p) => (
          <span key={p.name} className={p.cls} style={{ flexGrow: p.mb }} />
        ))}
      </div>
      <Legend items={parts.map((p) => ({ label: `${p.name} ${formatMb(p.mb)}`, swatch: p.cls }))} />
    </>
  )
}

// Small views for the Learn steps.

const KINDS = [
  { value: 'jvm', label: 'Scala or SQL' },
  { value: 'python', label: 'PySpark on Kubernetes' },
] as const

/** Learn step 1: from spark.executor.memory to the limit of the container. */
export function SparkHeapParts() {
  const [heapGb, setHeap] = useState(8)
  const [kind, setKind] = useState<keyof typeof OVERHEAD>('jvm')
  const c = { heapGb, cores: 1 }
  const over = overheadMb(heapGb, kind)
  return (
    <VisualFrame id="spark-heap-parts">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="spark.executor.memory"
              min={2}
              max={32}
              step={2}
              value={heapGb}
              onChange={setHeap}
              format={(v) => `${v} GB`}
            />
            <Choice label="The job" options={KINDS} value={kind} onChange={setKind} />
          </div>
          <div className="scene">
            <Place name="JVM heap" kind="process" stack word={`${heapGb} GB`}>
              <Token id="reserved" word="300 MB">
                reserved for Spark
              </Token>
              <Token id="unified" state="active" word={formatMb(unified(c))}>
                shared region: tasks and cache
              </Token>
              <Token id="user" word={formatMb(user(c))}>
                user memory: your objects
              </Token>
            </Place>
            <Place name="Memory overhead" kind="process" stack word={formatMb(over)}>
              <Token id="python">Python workers, network buffers, JVM itself</Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            The container limit is {heapGb} GB + {formatMb(over)} ={' '}
            {formatMb(heapGb * 1_024 + over)}. Sorts, joins and cached data share{' '}
            {formatMb(unified(c))} of it, and up to {formatMb(protectedMb(c))} of cached data is
            safe from eviction.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: runs on disk, and the merge. */
export function SparkSpillRuns() {
  const sim = useSim(spillMachine)
  const s = sim.state
  const tokens = (xs: readonly number[]) => xs.map((x) => <Segment key={x}>{x}</Segment>)
  return (
    <VisualFrame id="spark-spill-runs">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Memory of the task" kind="process" word={`${s.memory.length} of 3 rows`}>
              {s.memory.length > 0 && (
                <Token id="memory" rev={s.read}>
                  {tokens(s.memory)}
                </Token>
              )}
            </Place>
            <Place name="Local disk" kind="store" empty="no run">
              {s.runs.map((run, i) => (
                <Token key={i} id={`run-${i}`} from="memory">
                  run {i + 1}: {tokens(run)}
                </Token>
              ))}
            </Place>
            <Place name="Sorted output" empty="nothing yet">
              {s.output.length > 0 && (
                <Token id="output" from="run-0">
                  {tokens(s.output)}
                </Token>
              )}
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Sort 8 rows"
            actions={[{ label: spillLabel(s), event: 'go' as const }]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const ERRORS = (Object.keys(TROUBLES) as Trouble[]).map((value) => ({
  value,
  label: TROUBLES[value].label,
}))

/** Learn step 3: the message tells which memory was full. */
export function SparkOomKinds() {
  const [kind, setKind] = useState<Trouble>('driver')
  const t = TROUBLES[kind]
  const mark = (at: typeof t.at) =>
    t.at === at ? { state: 'failed' as const, word: t.word } : { word: 'fine' }
  const cause = (at: typeof t.at, usual: string) => (
    <Token id={at}>{t.at === at ? t.cause : usual}</Token>
  )
  return (
    <VisualFrame id="spark-oom-kinds">
      {() => (
        <>
          <Choice label="What you see" options={ERRORS} value={kind} onChange={setKind} />
          <div className="scene">
            <Place name="Driver" kind="process" {...mark('driver')}>
              {cause('driver', 'plans and small results')}
            </Place>
            <Place name="Executor heap" kind="process" {...mark('heap')}>
              {cause('heap', 'tasks, cached data, your objects')}
            </Place>
            <Place name="Executor overhead" kind="process" {...mark('overhead')}>
              {cause('overhead', 'Python workers, network buffers')}
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {t.fix}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a cache costs once and pays back per extra action. */
export function SparkCachePays() {
  const [actions, setActions] = useState(1)
  const m = cacheMinutes(actions)
  const worst = Math.max(m.without, m.with)
  return (
    <VisualFrame id="spark-cache-pays">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Actions that use the result"
              min={1}
              max={5}
              value={actions}
              onChange={setActions}
            />
          </div>
          <Place name="Minutes for all actions" stack>
            <ol className="bars">
              {[
                { name: 'no cache', min: m.without },
                { name: 'cached', min: m.with },
              ].map((r) => (
                <li key={r.name} className="bar-row">
                  <span className="bar-row__name">{r.name}</span>
                  <span className="bar-row__track" aria-hidden="true">
                    <span
                      className={`bar-row__fill${r.min === worst ? ' is-hot' : ''}`}
                      style={{ width: `${(r.min / worst) * 100}%` }}
                    />
                  </span>
                  <span className="bar-row__value">{r.min} min</span>
                </li>
              ))}
            </ol>
          </Place>
          <p className="stepper__caption" aria-live="polite">
            {actions === 1
              ? 'Used once: the cache is stored and never read. The job only gets slower.'
              : `The first action computes and stores the result. ${actions === 2 ? 'The second one reads' : `The next ${actions - 1} read`} it instead of computing it again.`}
          </p>
          <p className="viz__note">
            Example: {COMPUTE_MIN} minutes to compute, 3 to store, 1 to read back.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LAYOUT_CHOICE = (Object.keys(LAYOUTS) as Layout[]).map((value) => ({
  value,
  label: `${LAYOUTS[value].executors} × ${plural(LAYOUTS[value].cores, 'core')}`,
}))

/** Learn step 5: the same machine cut into 1, 3 or 16 executors. */
export function SparkExecutorLayout() {
  const [layout, setLayout] = useState<Layout>('three')
  const l = LAYOUTS[layout]
  const used = l.executors * containerGb(layout)
  const shown = Math.min(l.executors, 4)
  return (
    <VisualFrame id="spark-executor-layout">
      {() => (
        <>
          <Choice
            label="Executors on one machine"
            options={LAYOUT_CHOICE}
            value={layout}
            onChange={setLayout}
          />
          <div className="scene">
            <Place
              name={`Machine: ${NODE_CORES} cores, ${NODE_GB} GB`}
              kind="process"
              stack
              word={`${Math.round(used)} GB for Spark`}
            >
              {Array.from({ length: shown }, (_, i) => (
                <Token key={i} id={`executor-${i}`}>
                  <strong>Executor {i + 1}</strong>: {plural(l.cores, 'core')}, {l.heapGb} GB heap +{' '}
                  {(containerGb(layout) - l.heapGb).toFixed(1)} GB
                </Token>
              ))}
              {l.executors > shown && <Token id="more">and {l.executors - shown} more</Token>}
              <Token id="os">
                OS: {Math.round(NODE_GB - used)} GB, at least {OS_GB} needed
              </Token>
            </Place>
          </div>
          <div className="readouts">
            <Readout value={`${(l.heapGb / l.cores).toFixed(1)} GB`} label="heap per core" />
            <Readout value={String(l.cores)} label="tasks lost if one executor dies" />
            <Readout value={String(l.executors)} label="copies of a broadcast table" />
          </div>
          <p className="stepper__caption" aria-live="polite">
            {l.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
