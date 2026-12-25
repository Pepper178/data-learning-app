import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  assigned,
  capacity,
  code,
  currentLines,
  FILE_GB,
  FILES,
  machine,
  type CacheGb,
  type CacheState,
} from './models/ds-cache-warmup'
import {
  FILE_SIZES_MB,
  grow,
  hitRate,
  PARALLEL,
  PLAN_S,
  POINTER,
  scale,
  scan,
  SCAN_GB,
  SPLITS,
  TABLETS,
  type Kind,
  type PointerEvent,
  type PointerState,
} from './models/ds-storage-views'
import { PredictOnce } from './predict-once'

function Cluster({ s, slots, still }: { s: CacheState; slots: number; still: boolean }) {
  return (
    <Scene still={still}>
      <Place name="Object storage, Silo" kind="store">
        {FILES.map((f, i) => (
          <Token key={f} id={`s3-${i}`}>
            {f}, {FILE_GB} GB
          </Token>
        ))}
      </Place>
      <div className="boxes boxes--3">
        {s.nodes.map((n, cn) => (
          <Place
            key={cn}
            name={`CN ${cn + 1}`}
            kind="process"
            stack
            empty={slots === 0 ? 'no cache' : 'cache is empty'}
            {...(n.read
              ? {
                  state: 'active' as const,
                  word: `reads ${FILES[n.read.file]} from ${n.read.hit ? 'its cache' : 'Silo'}`,
                }
              : {
                  word: `for ${assigned(s.nodes.length, cn)
                    .map((f) => FILES[f])
                    .join(', ')}`,
                })}
          >
            {n.cache.map((f, i) => (
              <Token
                key={f}
                id={`cn${cn}-${f}`}
                from={`s3-${f}`}
                {...(n.read?.file === f
                  ? { state: 'active' as const, word: n.read.hit ? 'hit' : 'kept' }
                  : i === 0 && n.cache.length === slots
                    ? { state: 'waiting' as const, word: 'next to go' }
                    : {})}
              >
                {FILES[f]}
              </Token>
            ))}
          </Place>
        ))}
      </div>
    </Scene>
  )
}

function Runs({ s }: { s: CacheState }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <caption>Finished runs{s.runs.length === 0 && ': none yet'}</caption>
        <thead>
          <tr>
            <th scope="col">Run</th>
            <th scope="col">CNs</th>
            <th scope="col">Cached</th>
            <th scope="col">Time</th>
          </tr>
        </thead>
        <tbody>
          {s.runs.map((r, i) => (
            <tr key={i}>
              <th scope="row">{i + 1}</th>
              <td>{r.cns}</td>
              <td>{r.hits} of 4</td>
              <td>{r.seconds} s</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Warmup({ cacheGb, still }: { cacheGb: CacheGb; still: boolean }) {
  const [m] = useState(() => machine(cacheGb))
  const sim = useSim(m)
  const { s } = sim.state
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Query and settings"
            lines={code(cacheGb)}
            current={currentLines(cacheGb, sim.event)}
          />
          <Runs s={s} />
          <p className="viz__note">
            Example speeds per node: 6 s for a file from Silo, 1.5 s from the local disk. A run
            takes as long as its busiest node. StarRocks really caches small blocks, not whole
            files.
          </p>
        </>
      }
    >
      <Cluster s={s} slots={capacity(cacheGb)} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Scale compute, between two runs"
        actions={[
          { label: 'Add a CN', event: { type: 'add' } },
          { label: 'Remove a CN', event: { type: 'remove' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Break it, between two runs"
        actions={[
          { label: 'Restart the CNs', event: { type: 'restart' } },
          { label: 'Replace the CNs', event: { type: 'replace' } },
        ]}
      />
    </SimColumns>
  )
}

const CACHES = [
  { value: '0', label: 'none' },
  { value: '6', label: '6 GB' },
  { value: '24', label: '24 GB' },
] as const

export default function DsCacheWarmup() {
  const [cache, setCache] = useState<'0' | '6' | '24'>('6')
  return (
    <VisualFrame id="ds-cache-warmup">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Cache per compute node"
            options={CACHES}
            value={cache}
            onChange={setCache}
          />
          <Warmup key={cache} cacheGb={Number(cache) as CacheGb} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const KINDS = [
  { value: 'nothing', label: 'Shared-nothing' },
  { value: 'data', label: 'Shared-data' },
] as const

function Grow({ kind, still }: { kind: Kind; still: boolean }) {
  const [m] = useState(() => grow(kind))
  const sim = useSim(m)
  const { nodes, moved } = sim.state
  const newest = kind === 'nothing' ? `copies ${moved} GB` : 'works at once'
  return (
    <>
      <Scene still={still}>
        {kind === 'data' && (
          <Place name="Object storage" kind="store">
            <Token id="all">all {TABLETS} tablets</Token>
          </Place>
        )}
        <div className="boxes boxes--3">
          {Array.from({ length: nodes }, (_, i) => (
            <Place key={i} name={`Node ${i + 1}`} kind="process">
              <Token
                id={`node-${i}`}
                rev={nodes}
                {...(i === nodes - 1 &&
                  nodes > 2 && {
                    state: kind === 'nothing' ? ('waiting' as const) : ('new' as const),
                    word: newest,
                  })}
              >
                {kind === 'nothing' ? 'stores' : 'reads'} {TABLETS / nodes} tablets
              </Token>
            </Place>
          ))}
        </div>
      </Scene>
      <MiniSim
        sim={sim}
        label="Do"
        actions={[{ label: 'Add a node', event: { type: 'add' as const } }]}
      />
    </>
  )
}

/** Learn step 1: what moves when a node joins. */
export function DsSharedNothing() {
  const [kind, setKind] = useState<Kind>('nothing')
  return (
    <VisualFrame id="ds-shared-nothing">
      {({ reducedMotion }) => (
        <>
          <Choice label="The engine" options={KINDS} value={kind} onChange={setKind} />
          <Grow key={kind} kind={kind} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const seconds = (s: number) => `${Math.round(s * 10) / 10} s`

function TimeBars({ parts }: { parts: readonly { name: string; s: number; hot: boolean }[] }) {
  return (
    <ul className="bars">
      {parts.map((p) => (
        <li key={p.name} className="bar-row">
          <span className="bar-row__name">{p.name}</span>
          <span className="bar-row__track" aria-hidden="true">
            {p.s > 0 && (
              <span
                className={`bar-row__fill${p.hot ? ' is-hot' : ''}`}
                style={{ width: `${(p.s / 45) * 100}%` }}
              />
            )}
          </span>
          <span className="bar-row__value">{seconds(p.s)}</span>
        </li>
      ))}
    </ul>
  )
}

const fileSize = (i: number) => {
  const mb = FILE_SIZES_MB[i] ?? 1
  return mb < 1 ? `${mb * 1024} KB` : `${mb} MB`
}

/** Learn step 2: the same bytes in more and more requests. */
export function DsObjectRequests() {
  const [index, setIndex] = useState(1)
  const r = scan(FILE_SIZES_MB[index] ?? 1)
  return (
    <VisualFrame id="ds-object-requests">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Size of each file of a 4 GB table"
              min={0}
              max={FILE_SIZES_MB.length - 1}
              value={index}
              onChange={setIndex}
              format={fileSize}
            />
          </div>
          <TimeBars
            parts={[
              { name: 'Waiting', s: r.waiting, hot: r.waiting > r.transfer },
              { name: 'Transfer', s: r.transfer, hot: false },
            ]}
          />
          <p className="stepper__caption" aria-live="polite">
            Files of {fileSize(index)}: at least {r.files.toLocaleString('en-US')} requests.{' '}
            {r.waiting > r.transfer
              ? 'Most of the time is spent waiting for answers to start.'
              : 'Most of the time is spent on moving bytes, as it should be.'}
          </p>
          <p className="viz__note">
            Example: {PARALLEL} requests at a time, 40 ms until each one answers, 1 GB/s in total.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: files in the bucket are not the table until the pointer moves. */
export function DsCatalogPointer() {
  return (
    <MiniView<PointerState, PointerEvent>
      id="ds-catalog-pointer"
      machine={POINTER}
      label="Do"
      actions={(s) => [
        s.written > s.current
          ? { label: 'Spark commits', event: { type: 'commit' } }
          : { label: 'Spark writes files', event: { type: 'write' } },
        { label: 'StarRocks queries', event: { type: 'query' } },
      ]}
    >
      {({ state: s }) => (
        <>
          <div className="boxes">
            <Place name="Polaris" kind="store">
              <Token id="pointer" rev={s.current}>
                fct_orders is <strong>v{s.current}</strong>
              </Token>
            </Place>
            <Place name="Silo" kind="store" stack>
              {[s.current - 1, s.current].map((v) => (
                <Token
                  key={v}
                  id={`v${v}`}
                  {...(v === s.current
                    ? { state: 'active' as const, word: 'current' }
                    : { word: 'older' })}
                >
                  metadata v{v}
                </Token>
              ))}
              {s.written > s.current && (
                <Token id="new-files" state="stale" word="not in the table">
                  new data files
                </Token>
              )}
            </Place>
          </div>
          <Place name="StarRocks" kind="process" empty="has not asked yet">
            {s.read !== null && (
              <Token id="read" rev={s.read} from="pointer">
                last query read v{s.read}
              </Token>
            )}
          </Place>
        </>
      )}
    </MiniView>
  )
}

/** Learn step 4: how much of a scan must be warm. */
export function DsHitRate() {
  const [percent, setPercent] = useState(90)
  const r = hitRate(percent)
  const total = r.cache + r.remote
  return (
    <VisualFrame id="ds-hit-rate">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="Share of the scan found in the cache"
              min={0}
              max={100}
              step={10}
              value={percent}
              onChange={setPercent}
              format={(v) => `${v}%`}
            />
          </div>
          <TimeBars
            parts={[
              { name: 'Cache', s: r.cache, hot: false },
              { name: 'Silo', s: r.remote, hot: r.remote > r.cache },
            ]}
          />
          <p className="stepper__caption" aria-live="polite">
            {SCAN_GB} GB take {seconds(total)}.{' '}
            {percent === 100
              ? 'Everything is warm: this is as fast as it gets.'
              : percent === 0
                ? 'Everything is cold, as in the first run.'
                : `The ${100 - percent}% that is missing from the cache costs ${Math.round((r.remote / total) * 100)}% of the time.`}
          </p>
          <p className="viz__note">Example: 2 GB/s from the local disk, 0.5 GB/s from Silo.</p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: more nodes finish sooner for about the same node time. */
export function DsScaleCompute() {
  const [nodes, setNodes] = useState(2)
  const r = scale(nodes)
  const one = scale(1)
  const faster = Math.round((one.seconds / r.seconds) * 10) / 10
  const dearer = Math.round((r.nodeSeconds / one.nodeSeconds) * 100) - 100
  return (
    <VisualFrame id="ds-scale-compute">
      {() => (
        <>
          <div className="controls">
            <Slider label="Compute nodes" min={1} max={16} value={nodes} onChange={setNodes} />
          </div>
          <div className="readouts">
            <Readout value={`${r.seconds} s`} label="until the report is ready" />
            <Readout value={`${r.nodeSeconds} s`} label="node time you pay for" />
            <Readout
              value={String(r.idle)}
              label="nodes with nothing to read"
              tone={r.idle > 0 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="stepper__caption" aria-live="polite">
            {nodes === 1
              ? `One node reads all ${SPLITS} files, one after the other.`
              : r.idle > 0
                ? `There are only ${SPLITS} files to share out. More than ${SPLITS} nodes no longer help.`
                : `${nodes} nodes share ${SPLITS} files. The report is ready ${faster} times sooner than with one node, for ${dearer}% more node time.`}
          </p>
          <p className="viz__note">
            Example: 30 s per file and {PLAN_S} s to plan the query. An engine can split a large
            file between nodes; this example does not.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
