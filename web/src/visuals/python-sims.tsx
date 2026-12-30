// The See simulations of the Python topic.
import { useState, type ReactNode } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer, type SimActionsProps } from './kit/SimControls'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { Tables, type Stat } from './model-parts'
import { row, table, type TableData } from './models/model-parts'
import type { Asked, PredictEvent } from './models/predict-once'
import * as M from './models/python-sims'
import { PredictOnce } from './predict-once'

interface LayoutProps<S, E> {
  sim: Sim<S, E>
  tables: readonly TableData[]
  code: readonly string[]
  current?: number | readonly number[]
  stats: readonly Stat[]
  question?: ReactNode
  actions: SimActionsProps<S, NoInfer<E>>['actions']
}

/** Tables and controls on the left, code and numbers on the right. */
function Layout<S, E>(p: LayoutProps<S, E>) {
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Python, shortened"
            lines={p.code}
            {...(p.current !== undefined && { current: p.current })}
          />
          <div className="readouts">
            {p.stats.map((s) => (
              <Readout key={s.label} {...s} />
            ))}
          </div>
        </>
      }
    >
      <Tables list={p.tables} />
      <SimPlayer sim={p.sim} />
      {p.question}
      <SimActions sim={p.sim} label="Do" actions={p.actions} />
    </SimColumns>
  )
}

interface PickProps<T extends string> {
  id: string
  label: string
  options: readonly { value: T; label: string }[]
  first: T
  children: (value: T) => ReactNode
}

/** A visual with one choice above it; a new choice starts a new run. */
function Pick<T extends string>({ id, label, options, first, children }: PickProps<T>) {
  const [value, setValue] = useState<T>(first)
  return (
    <VisualFrame id={id}>
      {() => (
        <>
          <Choice label={label} options={options} value={value} onChange={setValue} />
          {children(value)}
        </>
      )}
    </VisualFrame>
  )
}

const LOOKUP_CODE: Record<M.Lookup, readonly string[]> = {
  list: [
    'for order in orders:',
    '    for c in customers:',
    '        if c["id"] == order["cust"]:',
    '            break',
  ],
  dict: [
    'by_id = {c["id"]: c',
    '         for c in customers}',
    'for order in orders:',
    '    c = by_id[order["cust"]]',
  ],
}
const LOOKUP_LARGE: Record<M.Lookup, string> = { list: '50 billion', dict: '1.1 million' }

function JoinRun({ how }: { how: M.Lookup }) {
  const sim = useSim(M.JOINS[how])
  const { s } = sim.state
  return (
    <Layout<Asked<M.JoinState>, M.JoinEvent | PredictEvent>
      sim={sim}
      tables={[
        table(
          'orders',
          ['order', 'customer'],
          M.ORDERS.map((o, i) =>
            i < s.order
              ? row([i + 1, o], 'active', 'found')
              : row([i + 1, o], undefined, i === s.order && s.looks > 0 ? 'searching' : 'open'),
          ),
        ),
        table(
          how === 'list' ? 'customers, a list' : 'by_id, a dict',
          ['place', 'customer'],
          s.built
            ? M.CUSTOMERS.map((c, i) =>
                s.at >= i ? row([i + 1, c], 'stale', 'looked at') : row([i + 1, c]),
              )
            : [],
          'not built yet',
        ),
      ]}
      code={LOOKUP_CODE[how]}
      current={how === 'list' ? 2 : s.looks === 0 ? [0, 1] : 3}
      stats={[
        { value: String(s.looks), label: 'looks so far' },
        {
          value: LOOKUP_LARGE[how],
          label: 'looks for 1 million orders and 100,000 customers',
          tone: how === 'list' ? 'bad' : 'good',
        },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: s.built ? 'Look at the next place' : 'Build the dict', event: { type: 'look' } },
      ]}
    />
  )
}

export const PyJoinLookup = () => (
  <Pick
    id="py-join-lookup"
    label="customers is a"
    options={[
      { value: 'list', label: 'list' },
      { value: 'dict', label: 'dict' },
    ]}
    first="list"
  >
    {(how) => <JoinRun key={how} how={how} />}
  </Pick>
)

function DefaultRun({ kind }: { kind: M.DefaultKind }) {
  const sim = useSim(M.CALLS[kind])
  const s = sim.state
  return (
    <Layout<M.CallState, M.CallEvent>
      sim={sim}
      tables={[
        table(
          'Lists after the call',
          ['List', 'Content'],
          [
            ...(kind === 'list'
              ? [
                  s.kept.length
                    ? row(['the default', M.showList(s.kept)], 'failed', 'remembers')
                    : row(['the default', '[]']),
                ]
              : []),
            row(['mine', M.showList(s.mine)]),
            row(['returned', s.returned ? M.showList(s.returned) : '–']),
          ],
        ),
      ]}
      code={M.DEFAULTS[kind].code}
      stats={[
        { value: String(s.calls), label: 'calls so far, 4 at most' },
        {
          value: String(s.kept.length),
          label: 'rows left over in the default',
          tone: s.kept.length ? 'bad' : 'neutral',
        },
      ]}
      actions={[
        { label: 'add(row)', event: { type: 'plain' } },
        { label: 'add(row, mine)', event: { type: 'mine' } },
      ]}
    />
  )
}

export const PyDefaultArgument = () => (
  <Pick
    id="py-default-argument"
    label="Default value"
    options={M.DEFAULT_IDS.map((value) => ({ value, label: M.DEFAULTS[value].label }))}
    first="list"
  >
    {(kind) => <DefaultRun key={kind} kind={kind} />}
  </Pick>
)

const BATCH_LINES = [
  'orders = Batch(size=2)',
  'clicks = Batch(size=500)',
  ...Object.values(M.BATCH_CODE),
]

export function PyBatchObjects() {
  const sim = useSim(M.BATCHES)
  const s = sim.state
  const act = (type: M.BatchEvent['type']) => ({ label: M.BATCH_CODE[type], event: { type } })
  return (
    <VisualFrame id="py-batch-objects">
      {() => (
        <Layout<M.BatchState, M.BatchEvent>
          sim={sim}
          tables={[
            table(
              'Objects of the class Batch',
              ['Object', 'size', 'count'],
              [
                s.closed
                  ? row(['orders', 2, s.orders], 'stale', 'closed')
                  : row(['orders', 2, s.orders], undefined, 'open'),
                row(['clicks', 500, s.clicks], undefined, 'open'),
              ],
            ),
          ]}
          code={BATCH_LINES}
          current={s.last ? BATCH_LINES.indexOf(M.BATCH_CODE[s.last]) : [0, 1]}
          stats={[
            { value: s.error ?? 'none', label: 'last error', tone: s.error ? 'bad' : 'neutral' },
          ]}
          actions={[act('orders'), act('clicks'), act('close'), act('count'), act('zero')]}
        />
      )}
    </VisualFrame>
  )
}

const DESIGN_CODE: Record<M.Design, readonly string[]> = {
  inherit: [
    'class CsvToPostgres(Pipeline):',
    '    def read(self): ...',
    '    def write(self, row): ...',
  ],
  compose: ['job = Pipeline(', '    source=CsvSource(path),', '    sink=PostgresSink(url))'],
}

function PartsRun({ design }: { design: M.Design }) {
  const sim = useSim(M.PARTS[design])
  const { s } = sim.state
  const names = M.classNames(design, s)
  const before = new Set(M.classNames(design, { sources: 2, sinks: 2, added: 0 }))
  return (
    <Layout<Asked<M.PartsState>, M.PartsEvent | PredictEvent>
      sim={sim}
      tables={[
        table(
          'Classes to write',
          ['Class'],
          names.map((n) => (before.has(n) ? row([n]) : row([n], 'new', 'new'))),
        ),
      ]}
      code={DESIGN_CODE[design]}
      stats={[
        { value: `${s.sources} × ${s.sinks}`, label: 'sources and targets' },
        { value: String(names.length), label: 'classes in all' },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: 'Add the source Kafka', event: { type: 'source' } },
        { label: 'Add the target Iceberg', event: { type: 'sink' } },
      ]}
    />
  )
}

export const PyPipelineParts = () => (
  <Pick
    id="py-pipeline-parts"
    label="Design"
    options={[
      { value: 'inherit', label: 'Inheritance' },
      { value: 'compose', label: 'Composition' },
    ]}
    first="inherit"
  >
    {(design) => <PartsRun key={design} design={design} />}
  </Pick>
)

function TripRun({ format }: { format: M.Format }) {
  const sim = useSim(M.TRIPS[format])
  const { stage } = sim.state.s
  const same = M.unchanged(format)
  return (
    <Layout<Asked<M.TripState>, M.TripEvent | PredictEvent>
      sim={sim}
      tables={[M.tripTable(format, stage)]}
      code={M.FORMAT_CODE[format]}
      {...(stage > 0 && { current: stage - 1 })}
      stats={[
        {
          value: stage < 2 ? '?' : `${same} of 4`,
          label: 'values unchanged',
          tone: stage < 2 ? 'neutral' : same === 4 ? 'good' : 'bad',
        },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[{ label: stage === 0 ? 'Write the file' : 'Read the file', event: { type: 'go' } }]}
    />
  )
}

export const PyFormatRoundtrip = () => (
  <Pick
    id="py-format-roundtrip"
    label="Format"
    options={[
      { value: 'csv', label: 'CSV' },
      { value: 'json', label: 'JSON' },
      { value: 'parquet', label: 'Parquet' },
    ]}
    first="csv"
  >
    {(format) => <TripRun key={format} format={format} />}
  </Pick>
)

const PIPE_CODE: Record<M.Pipe, readonly string[]> = {
  list: [
    'rows = [read(l) for l in file]',
    'big = [r for r in rows if r >= 10]',
    'total = sum(big)',
  ],
  generator: [
    'rows = (read(l) for l in file)',
    'big = (r for r in rows if r >= 10)',
    'total = sum(big)',
  ],
}

function PipeRun({ how }: { how: M.Pipe }) {
  const sim = useSim(M.PIPE_RUNS[how])
  const s = sim.state
  return (
    <Layout<M.PipeState, M.PipeEvent>
      sim={sim}
      tables={[M.pipeTable(how, s)]}
      code={PIPE_CODE[how]}
      {...(s.step > 0 && { current: how === 'list' ? s.step - 1 : [0, 1, 2] })}
      stats={[
        { value: String(s.held), label: 'values in memory now' },
        {
          value: how === 'list' ? '15 million' : '1',
          label: 'values at most, for 10 million rows, half of them big',
          tone: how === 'list' ? 'bad' : 'good',
        },
        { value: String(s.total), label: 'total' },
      ]}
      actions={[
        {
          label: how === 'list' ? 'Run the next line' : 'Pull the next row',
          event: { type: 'go' },
        },
      ]}
    />
  )
}

export const PyGeneratorPipe = () => (
  <Pick
    id="py-generator-pipe"
    label="Steps are"
    options={[
      { value: 'list', label: 'lists' },
      { value: 'generator', label: 'generators' },
    ]}
    first="list"
  >
    {(how) => <PipeRun key={how} how={how} />}
  </Pick>
)

function RetryRun({ fault, limit }: { fault: M.Fault; limit: M.Limit }) {
  const [machine] = useState(() => M.retryMachine(fault, Number(limit)))
  const sim = useSim(machine)
  const s = sim.state
  return (
    <Layout<M.RetryState, M.RetryEvent>
      sim={sim}
      tables={[
        table('Attempts', ['Attempt', 'Starts at'], M.retryRows(fault, s), 'nothing tried yet'),
      ]}
      code={[
        `for n in range(1, ${limit} + 1):`,
        '    try:',
        '        return call()',
        '    except TimeoutError:',
        `        if n == ${limit}: raise`,
        '        time.sleep(2 ** (n - 1))',
      ]}
      {...(s.tries > 0 && {
        current: s.result === 'open' ? 5 : s.result === 'ok' ? 2 : fault === 'password' ? 2 : 4,
      })}
      stats={[
        { value: `${s.waited} s`, label: 'time spent waiting' },
        {
          value: { open: 'running', ok: 'success', failed: 'failed' }[s.result],
          label: 'the job',
          tone: s.result === 'ok' ? 'good' : s.result === 'failed' ? 'bad' : 'neutral',
        },
      ]}
      actions={[{ label: 'Make the next attempt', event: { type: 'go' } }]}
    />
  )
}

export function PyRetryWaits() {
  const [fault, setFault] = useState<M.Fault>('short')
  const [limit, setLimit] = useState<M.Limit>('4')
  return (
    <VisualFrame id="py-retry-waits">
      {() => (
        <>
          <Choice
            label="What is wrong"
            options={M.FAULT_IDS.map((value) => ({ value, label: M.FAULTS[value] }))}
            value={fault}
            onChange={setFault}
          />
          <Choice
            label="Attempts allowed"
            options={[
              { value: '2', label: '2' },
              { value: '4', label: '4' },
            ]}
            value={limit}
            onChange={setLimit}
          />
          <RetryRun key={`${fault}-${limit}`} fault={fault} limit={limit} />
        </>
      )}
    </VisualFrame>
  )
}

const PAGE_CODE: Record<M.Paging, readonly string[]> = {
  offset: ['params = {"limit": 3,', '          "offset": page * 3}'],
  cursor: ['params = {"limit": 3,', '          "before": last_id}'],
}

function PageRun({ how }: { how: M.Paging }) {
  const sim = useSim(M.PAGES[how])
  const s = sim.state
  const doubled = M.doubled(s)
  const missed = M.missed(s)
  return (
    <Layout<M.PageState, M.PageEvent>
      sim={sim}
      tables={[
        table(
          'Orders in the shop',
          ['order'],
          s.shop.map((o) =>
            s.got.includes(o)
              ? row([o], 'active', 'read')
              : row(
                  [o],
                  s.done && o < 108 ? 'failed' : undefined,
                  !s.done ? 'open' : o < 108 ? 'missed' : 'for the next run',
                ),
          ),
        ),
        table(
          'Your copy',
          ['order'],
          s.got.map((o, i) => (s.got.indexOf(o) < i ? row([o], 'failed', 'double') : row([o]))),
          'empty',
        ),
      ]}
      code={PAGE_CODE[how]}
      stats={[
        { value: String(s.pages), label: 'pages read' },
        { value: String(doubled), label: 'doubled', tone: doubled ? 'bad' : 'neutral' },
        {
          value: s.done ? String(missed) : '?',
          label: 'missed',
          tone: missed ? 'bad' : 'neutral',
        },
      ]}
      actions={[
        { label: 'Read the next page', event: { type: 'page' } },
        { label: 'A new order arrives', event: { type: 'add' } },
        { label: 'Order 106 is deleted', event: { type: 'delete' } },
      ]}
    />
  )
}

export const PyPageDrift = () => (
  <Pick
    id="py-page-drift"
    label="Paging by"
    options={[
      { value: 'offset', label: 'offset' },
      { value: 'cursor', label: 'cursor' },
    ]}
    first="offset"
  >
    {(how) => <PageRun key={how} how={how} />}
  </Pick>
)

function WayRun({ way, name }: { way: M.Way; name: string }) {
  const sim = useSim(M.RUNS[way])
  const { s } = sim.state
  const ok = M.right(s.rows)
  return (
    <Layout<Asked<M.RunState>, M.RunEvent | PredictEvent>
      sim={sim}
      tables={[M.dayTable(name, s.rows)]}
      code={M.WAYS[way].code}
      stats={[
        { value: String(s.runs), label: 'starts, 4 at most' },
        {
          value: String(s.rows.length),
          label: 'orders that a report sees, right is 3',
          tone: ok ? 'good' : s.rows.length ? 'bad' : 'neutral',
        },
      ]}
      question={<PredictOnce sim={sim} />}
      actions={[
        { label: 'Run to the end', event: { type: 'run' } },
        { label: 'Run and crash after two', event: { type: 'crash' } },
      ]}
    />
  )
}

export const PyLoadCrash = () => (
  <Pick
    id="py-load-crash"
    label="Write with"
    options={M.LOAD_WAYS.map((value) => ({ value, label: M.WAYS[value].label }))}
    first="each"
  >
    {(way) => <WayRun key={way} way={way} name="Table orders, one day" />}
  </Pick>
)

export const PySafeRerun = () => (
  <Pick
    id="py-safe-rerun"
    label="Write with"
    options={M.FILE_WAYS.map((value) => ({ value, label: M.WAYS[value].label }))}
    first="append"
  >
    {(way) => <WayRun key={way} way={way} name="File of the day" />}
  </Pick>
)

function ReadRun({ how }: { how: M.Reader }) {
  const sim = useSim(M.READS[how])
  const s = sim.state
  const n = M.blocksRead(how, s)
  return (
    <Layout<M.ReadState, M.ReadEvent>
      sim={sim}
      tables={[
        table(
          'Parquet file: 4 groups, 6 columns',
          ['Group', 'Blocks read'],
          M.GROUPS.map((g, i) => {
            if (!s.ran) return row([g, '–'], undefined, 'not read')
            const blocks = M.readIn(how, s, i)
            return blocks
              ? row([g, `${blocks} of 6`], 'active', 'read')
              : row([g, '0 of 6'], 'stale', 'skipped')
          }),
        ),
      ]}
      code={M.readCode(how, s)}
      current={M.readCode(how, s).length - 1}
      stats={[
        {
          value: s.ran ? `${n} of 24` : '0 of 24',
          label: 'blocks read from disk',
          tone: !s.ran ? 'neutral' : n === 24 ? 'bad' : 'good',
        },
      ]}
      actions={[
        { label: 'Keep only 3 March', event: { type: 'filter' } },
        { label: 'Keep 2 columns', event: { type: 'select' } },
        ...(how === 'lazy' ? [{ label: 'Call collect()', event: { type: 'run' } as const }] : []),
      ]}
    />
  )
}

export const PyLazyReading = () => (
  <Pick
    id="py-lazy-reading"
    label="How to read"
    options={[
      { value: 'eager', label: 'Load first (pandas)' },
      { value: 'lazy', label: 'Plan first (Polars)' },
    ]}
    first="eager"
  >
    {(how) => <ReadRun key={how} how={how} />}
  </Pick>
)

const LANE_CODE: Record<M.Lane, readonly string[]> = {
  serial: ['results = [work(j) for j in jobs]'],
  threads: ['with ThreadPoolExecutor(4) as p:', '    results = list(p.map(work, jobs))'],
  processes: ['with ProcessPoolExecutor(4) as p:', '    results = list(p.map(work, jobs))'],
  async: ['results = await asyncio.gather(', '    *(work(j) for j in jobs))'],
}

function LaneRun({ work, lane }: { work: M.Work; lane: M.Lane }) {
  const [machine] = useState(() => M.laneMachine(work, lane))
  const sim = useSim(machine)
  const { t } = sim.state.s
  return (
    <Layout<Asked<M.LaneState>, M.LaneEvent | PredictEvent>
      sim={sim}
      tables={[
        table(
          `After ${t} ${t === 1 ? 'second' : 'seconds'}`,
          ['Job', 'Done'],
          [0, 1, 2, 3].map((i) => {
            const p = M.progress(work, lane, i, t)
            const cells = [i + 1, `${p}%`]
            return p === 100
              ? row(cells, 'active', 'finished')
              : row(cells, undefined, p > 0 ? 'in turns' : 'open')
          }),
        ),
      ]}
      code={LANE_CODE[lane]}
      stats={[{ value: `${t} s`, label: 'time so far' }]}
      question={<PredictOnce sim={sim} />}
      actions={[{ label: 'Let 1 second pass', event: { type: 'tick' } }]}
    />
  )
}

export function PyParallelLanes() {
  const [work, setWork] = useState<M.Work>('wait')
  const [lane, setLane] = useState<M.Lane>('threads')
  return (
    <VisualFrame id="py-parallel-lanes">
      {() => (
        <>
          <Choice
            label="The jobs"
            options={[
              { value: 'wait', label: 'wait for a server' },
              { value: 'compute', label: 'compute in Python' },
            ]}
            value={work}
            onChange={setWork}
          />
          <Choice
            label="Run them with"
            options={M.LANE_IDS.map((value) => ({ value, label: M.LANES[value] }))}
            value={lane}
            onChange={setLane}
          />
          <LaneRun key={`${work}-${lane}`} work={work} lane={lane} />
        </>
      )}
    </VisualFrame>
  )
}
