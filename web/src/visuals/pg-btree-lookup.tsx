import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Inspector } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  chosen,
  code,
  costs,
  ENTRIES,
  inBounds,
  key,
  leaves,
  matches,
  progress,
  QUERIES,
  show,
  UPDATED,
  visits,
  walk,
  type Config,
  type Entry,
  type Leaf,
  type Order,
  type QueryId,
  type Scan,
  type WalkState,
} from './models/pg-btree-lookup'
import {
  brinRanges,
  GIN_QUERIES,
  ginRows,
  HEIGHT_ROWS,
  levels,
  mayHold,
  POSTINGS,
  PRODUCTS,
  SHARES,
  VARIANTS,
  writes,
  type GinEntry,
  type GinQuery,
  type IndexName,
  type Variant,
} from './models/pg-index-views'
import { cheapest, ORDERS, scanCosts } from './models/pg-planner-cost'

const num = (n: number) => n.toLocaleString('en-US')

const seenState = (now: boolean, before: boolean) =>
  now ? ({ state: 'active', word: 'read now' } as const) : before ? ({ word: 'read' } as const) : {}

/** One leaf: only its first and last key until the scan reads it. */
function LeafPlace({
  c,
  leaf,
  now,
  before,
}: {
  c: Config
  leaf: Leaf
  now: boolean
  before: boolean
}) {
  const first = leaf.entries[0]
  const last = leaf.entries.at(-1)
  const q = QUERIES[c.query]
  return (
    <Place name={`Leaf ${leaf.id}`} kind="store" stack {...seenState(now, before)}>
      {now || before
        ? leaf.entries.map((e) => (
            <Token
              key={e.page}
              id={`entry-${e.page}`}
              {...(matches(e, q)
                ? { state: 'active', word: 'match' }
                : inBounds(e, q, c.order)
                  ? { state: 'stale', word: 'read, no match' }
                  : {})}
            >
              {key(e, c.order)} → ({e.page},1)
            </Token>
          ))
        : first &&
          last && (
            <Token id={`leaf-${leaf.id}`}>
              {key(first, c.order)} … {key(last, c.order)}
            </Token>
          )}
    </Place>
  )
}

function WalkScene({ c, s, still }: { c: Config; s: WalkState; still: boolean }) {
  const all = leaves(c.order)
  const { read } = progress(c, s)
  const last = read.at(-1)
  const at = (kind: string, id: number) =>
    [
      last?.kind === kind && last.id === id,
      read.some((v) => v.kind === kind && v.id === id),
    ] as const
  const firstKey = (leaf: number) => {
    const e = all[leaf - 1]?.entries[0]
    return e ? key(e, c.order) : ''
  }
  const heap = read.filter((v) => v.kind === 'heap')
  const whole = read.some((v) => v.kind === 'all')
  const rowAt = (page: number) => ENTRIES.find((e) => e.page === page) as Entry
  const inHeap = ENTRIES.filter((e) => matches(e, QUERIES[c.query]))
  return (
    <Scene still={still}>
      <p className="viz__stage">Index · one page per box</p>
      <div className="boxes">
        <Place name="Root" kind="store" stack {...seenState(...at('root', 0))}>
          <Token id="down-1">smaller keys → internal 1</Token>
          <Token id="down-2">from {firstKey(4)} → internal 2</Token>
        </Place>
        {[1, 2].map((i) => (
          <Place
            key={i}
            name={`Internal ${i}`}
            kind="store"
            stack
            {...seenState(...at('internal', i))}
          >
            {[1, 2, 3].map((k) => {
              const leaf = (i - 1) * 3 + k
              return (
                <Token key={k} id={`link-${leaf}`}>
                  {k === 1 ? 'smaller keys' : `from ${firstKey(leaf)}`} → leaf {leaf}
                </Token>
              )
            })}
          </Place>
        ))}
      </div>
      <div className="boxes boxes--3">
        {all.map((leaf) => {
          const [now, before] = at('leaf', leaf.id)
          return <LeafPlace key={leaf.id} c={c} leaf={leaf} now={now} before={before} />
        })}
      </div>
      <p className="viz__stage">Table orders · 24 heap pages, in order of arrival</p>
      <Place
        name="Heap pages read"
        kind="store"
        empty={s.scan === 'Index Only Scan' ? 'none needed so far' : 'none yet'}
      >
        {whole
          ? [
              <Token key="all" id="all" state="active" word="read now">
                pages 0 to 23, in order
              </Token>,
              ...inHeap.map((e) => (
                <Token key={e.page} id={`heap-${e.page}`}>
                  page {e.page}: customer {e.customer}, 12-0{e.day}
                </Token>
              )),
            ]
          : heap.map((v) => (
              <Token
                key={v.id}
                id={`heap-${v.id}`}
                from={`entry-${v.id}`}
                {...seenState(v === last, false)}
              >
                page {v.id}: customer {rowAt(v.id).customer}, 12-0{rowAt(v.id).day}
              </Token>
            ))}
      </Place>
    </Scene>
  )
}

const QUERY_OPTIONS = (Object.keys(QUERIES) as QueryId[]).map((value) => ({
  value,
  label: QUERIES[value].label,
}))
const ORDER_OPTIONS: readonly { value: Order; label: string }[] = [
  { value: 'customer-first', label: '(customer_id, created_at)' },
  { value: 'date-first', label: '(created_at, customer_id)' },
]

function Simulation({ c, still }: { c: Config; still: boolean }) {
  const [machine] = useState(() => walk(c))
  const sim = useSim(machine)
  const s = sim.state
  const { index, heap } = progress(c, s)
  const all = costs(c)
  const names = Object.keys(all) as Scan[]
  const best = chosen(c)
  const indexScan: Scan = c.covering ? 'Index Only Scan' : 'Index Scan'
  const total = s.scan ? visits(c, s.scan, s.updated).length : 0

  return (
    <SimColumns
      side={
        <>
          <CodePanel label="What you run" lines={code(c)} />
          {s.phase === 'start' ? (
            <p className="viz__note">The planner has not compared any scan yet.</p>
          ) : (
            s.phase === 'planned' && (
              <Inspector
                label="Page cost of each scan"
                facts={names.map((name) => ({ name, value: show(all[name] ?? 0) }))}
              />
            )
          )}
          <div className="readouts">
            <Readout value={s.scan ?? 'not planned'} label="scan in use" />
            <Readout value={String(index)} label="index pages read" />
            <Readout value={String(heap)} label="heap pages read" />
          </div>
          <p className="viz__note">
            Tiny example: 4 entries on a leaf and 1 row on a heap page. Costs count pages only: 1 in
            order, 4 for a random page. Without skip scan (PostgreSQL 18).
          </p>
        </>
      }
    >
      <WalkScene c={c} s={s} still={still} />
      <SimPlayer sim={sim} />
      {s.phase !== 'start' && (!s.forced || s.prediction !== undefined) && (
        <Predict
          question={`${ENTRIES.filter((e) => matches(e, QUERIES[c.query])).length} of 24 rows match. Which scan will the planner pick?`}
          options={names}
          answer={best}
          prediction={s.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.phase === 'planned'}
          why={`The page costs are: ${names.map((n) => `${n} ${show(all[n] ?? 0)}`).join(', ')}.`}
        />
      )}
      <SimActions
        sim={sim}
        label="Force another scan and compare"
        actions={[
          { label: indexScan, event: { type: 'force', scan: indexScan } },
          { label: 'Bitmap Heap Scan', event: { type: 'force', scan: 'Bitmap Heap Scan' } },
          { label: 'Seq Scan', event: { type: 'force', scan: 'Seq Scan' } },
        ]}
      />
      {c.covering && (
        <SimActions
          sim={sim}
          label={total > 0 && s.done < total ? 'Break it, when the scan is finished' : 'Break it'}
          actions={[
            { label: `UPDATE the row on page ${UPDATED}`, event: { type: 'update' } },
            { label: 'VACUUM', event: { type: 'vacuum' } },
          ]}
        />
      )}
    </SimColumns>
  )
}

export default function PgBtreeLookup() {
  const [query, setQuery] = useState<QueryId>('range')
  const [order, setOrder] = useState<Order>('customer-first')
  const [covering, setCovering] = useState(false)
  return (
    <VisualFrame id="pg-btree-lookup">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Query" options={QUERY_OPTIONS} value={query} onChange={setQuery} />
            <Choice
              label="Index on orders"
              options={ORDER_OPTIONS}
              value={order}
              onChange={setOrder}
            />
            <Toggle label="INCLUDE (total)" pressed={covering} onChange={setCovering} />
          </div>
          <Simulation
            key={`${query} ${order} ${covering}`}
            c={{ query, order, covering }}
            still={reducedMotion}
          />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

export function PgBtreeHeight() {
  const [index, setIndex] = useState(2)
  const rows = HEIGHT_ROWS[index] ?? 100
  const pages = levels(rows)
  return (
    <VisualFrame id="pg-btree-height">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Rows in the table"
              min={0}
              max={HEIGHT_ROWS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => num(HEIGHT_ROWS[i] ?? 0)}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Levels of the index, root first" stack>
              {pages.map((n, i) => (
                <Token key={pages.length - i} id={`level-${pages.length - i}`}>
                  {i === pages.length - 1
                    ? pages.length === 1
                      ? 'root, which is also the only leaf'
                      : 'leaf pages'
                    : i === 0
                      ? 'root'
                      : 'internal pages'}
                  : <strong>{num(n)}</strong>
                </Token>
              ))}
            </Place>
          </Scene>
          <div className="readouts">
            <Readout value={String(pages.length)} label="index pages one lookup reads" />
            <Readout value={num(pages.reduce((a, b) => a + b, 0))} label="index pages in all" />
          </div>
          <p className="viz__note">
            For a bigint key: about 366 entries on a leaf and 285 on an upper page.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const SCAN_WORK = {
  'Index Scan': (n: string) => `${n} rows, one heap visit each, in key order`,
  'Bitmap Heap Scan': (n: string) => `${n} rows, each heap page once, in file order`,
  'Seq Scan': () => 'every page of the table, no index',
}

export function PgScanChoice() {
  const [index, setIndex] = useState(1)
  const [ssd, setSsd] = useState(false)
  const [sorted, setSorted] = useState(false)
  const share = SHARES[index] ?? 1
  const rows = Math.round((share / 100) * ORDERS.rows)
  const all = scanCosts(rows, ssd ? 1.1 : 4, sorted ? 1 : 0)
  const best = cheapest(all)
  return (
    <VisualFrame id="pg-scan-choice">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Rows that match"
              min={0}
              max={SHARES.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => `${SHARES[i]} %`}
            />
            <Toggle label="random_page_cost = 1.1" pressed={ssd} onChange={setSsd} />
            <Toggle label="Table stored in key order" pressed={sorted} onChange={setSorted} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Planner compares" stack>
              {(Object.keys(all) as (keyof typeof all)[]).map((scan) => (
                <Token
                  key={scan}
                  id={scan}
                  {...(scan === best && { state: 'active', word: 'cheapest' })}
                >
                  <strong>
                    {scan}: {num(Math.round(all[scan]))}
                  </strong>
                  <br />
                  {SCAN_WORK[scan](num(rows))}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="visually-hidden" aria-live="polite">
            Cheapest: {best}
          </p>
          <p className="viz__note">
            Costs from the planner’s formulas for an example table of 20 million orders in 1 million
            pages. They have no unit.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FEW = ENTRIES.filter((e) => e.customer <= 43)
const ORDER_QUERIES = QUERY_OPTIONS.filter((o) => o.value !== 'point')

export function PgIndexOrder() {
  const [order, setOrder] = useState<Order>('customer-first')
  const [query, setQuery] = useState<QueryId>('day')
  const q = QUERIES[query]
  const pages = leaves(order, FEW)
  const read = FEW.filter((e) => inBounds(e, q, order)).length
  const hits = FEW.filter((e) => matches(e, q)).length
  return (
    <VisualFrame id="pg-index-order">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Index on orders"
              options={ORDER_OPTIONS}
              value={order}
              onChange={setOrder}
            />
            <Choice label="Query" options={ORDER_QUERIES} value={query} onChange={setQuery} />
          </div>
          <CodePanel label="Filter" lines={q.where} />
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {pages.map((leaf) => (
                <Place key={leaf.id} name={`Leaf ${leaf.id}`} kind="store" stack>
                  {leaf.entries.map((e) => (
                    <Token
                      key={e.page}
                      id={String(e.page)}
                      {...(matches(e, q)
                        ? { state: 'active', word: 'match' }
                        : inBounds(e, q, order)
                          ? { state: 'stale', word: 'read, no match' }
                          : { word: 'not read' })}
                    >
                      {key(e, order)}
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            The scan reads {read} of 12 entries to find {hits}.{' '}
            {read === hits
              ? 'The matches sit next to each other, so it jumps to the first and stops after the last.'
              : read === FEW.length
                ? 'The matches are spread out in this order, so it cannot jump to them.'
                : 'It jumps to the first day, but from there it also reads the entries of other customers.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const VARIANT_OPTIONS = (Object.keys(VARIANTS) as Variant[]).map((value) => ({
  value,
  label: VARIANTS[value].label,
}))

export function PgIndexVariants() {
  const [variant, setVariant] = useState<Variant>('partial')
  const [query, setQuery] = useState('0')
  const v = VARIANTS[variant]
  const q = v.queries[query === '0' ? 0 : 1]
  return (
    <VisualFrame id="pg-index-variants">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Index" options={VARIANT_OPTIONS} value={variant} onChange={setVariant} />
            <Choice
              label="Query"
              options={v.queries.map((x, i) => ({ value: String(i), label: x.label }))}
              value={query}
              onChange={setQuery}
            />
          </div>
          <CodePanel label="Index and query" lines={[...v.create, '', ...q.sql]} />
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="In a leaf page" kind="store" stack>
                {v.leaf.map((line) => (
                  <Token key={line} id={line}>
                    {line}
                  </Token>
                ))}
              </Place>
              <Place
                name="Plan"
                {...(q.uses
                  ? ({ state: 'active', word: 'full benefit' } as const)
                  : ({ state: 'waiting', word: 'not what you hoped' } as const))}
              >
                <Token id="plan" rev={q.plan}>
                  {q.plan}
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {q.why}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

export function PgIndexWrites() {
  const sim = useSim(writes)
  const s = sim.state
  const names: IndexName[] = ['product_id', 'warehouse_id', ...(s.qtyIndex ? ['qty' as const] : [])]
  return (
    <VisualFrame id="pg-index-writes">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Table inventory" kind="store">
                <Token id="heap" rev={s.heap}>
                  {s.heap} row versions written
                </Token>
              </Place>
              {names.map((name) => (
                <Place
                  key={name}
                  name={`Index on ${name}`}
                  kind="store"
                  {...(s.touched.includes(name)
                    ? ({ state: 'active', word: 'new entry' } as const)
                    : s.hot
                      ? { word: 'untouched' }
                      : {})}
                >
                  <Token id={name} rev={s.entries[name]} from="heap">
                    {s.entries[name]} {s.entries[name] === 1 ? 'entry' : 'entries'} written
                  </Token>
                </Place>
              ))}
            </div>
          </Scene>
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'INSERT a row', event: { type: 'insert' as const } },
              { label: 'UPDATE qty', event: { type: 'update' as const } },
              {
                label: s.qtyIndex ? 'DROP INDEX on qty' : 'CREATE INDEX on qty',
                event: { type: 'index' as const },
              },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const KIND_OPTIONS = [
  { value: 'brin', label: 'BRIN' },
  { value: 'gin', label: 'GIN' },
] as const

function Brin({ still }: { still: boolean }) {
  const [day, setDay] = useState(2)
  const [inOrder, setInOrder] = useState(true)
  const ranges = brinRanges(inOrder)
  const read = ranges.filter((r) => mayHold(r, day)).length
  return (
    <>
      <div className="controls">
        <Slider
          label="Query one day of clickstream"
          min={1}
          max={6}
          value={day}
          onChange={setDay}
          format={(d) => `12-0${d}`}
        />
        <Toggle label="Rows arrive in time order" pressed={inOrder} onChange={setInOrder} />
      </div>
      <Scene still={still}>
        <Place name="BRIN: min and max per 128 pages" kind="store" stack>
          {ranges.map((r) => (
            <Token
              key={r.pages}
              id={r.pages}
              {...(mayHold(r, day)
                ? { state: 'active', word: 'read' }
                : { state: 'stale', word: 'skipped' })}
            >
              pages {r.pages}: 12-0{r.min} to 12-0{r.max}
            </Token>
          ))}
        </Place>
      </Scene>
      <p className="stepper__caption" aria-live="polite">
        {read} of {ranges.length} ranges may hold that day, so {num(read * 128)} pages are read and
        every row in them is checked.
      </p>
    </>
  )
}

const GIN_OPTIONS = (Object.keys(GIN_QUERIES) as GinQuery[]).map((value) => ({
  value,
  label: GIN_QUERIES[value].label,
}))

function Gin({ still }: { still: boolean }) {
  const [query, setQuery] = useState<GinQuery>('red')
  const needed: readonly GinEntry[] = GIN_QUERIES[query].entries
  const rows = ginRows(query)
  return (
    <>
      <div className="controls">
        <Choice label="WHERE attributes" options={GIN_OPTIONS} value={query} onChange={setQuery} />
      </div>
      <Scene still={still}>
        <div className="boxes boxes--3">
          <Place name="GIN: each key and value, with its rows" kind="store" stack>
            {(Object.keys(POSTINGS) as GinEntry[]).map((entry) => (
              <Token
                key={entry}
                id={entry}
                {...(needed.includes(entry) && { state: 'active', word: 'looked up' })}
              >
                {entry} → {POSTINGS[entry].join(' ')}
              </Token>
            ))}
          </Place>
          <Place name="Table products" kind="store" stack>
            {PRODUCTS.map((p) => (
              <Token
                key={p.ctid}
                id={p.ctid}
                {...(rows.includes(p.ctid) && { state: 'active', word: 'in every list' })}
              >
                {p.ctid} {p.attributes}
              </Token>
            ))}
          </Place>
        </div>
      </Scene>
      <p className="stepper__caption" aria-live="polite">
        The lists are combined, and {rows.length === 1 ? '1 row is' : `${rows.length} rows are`}{' '}
        left. Those rows are read from the table and checked once more.
      </p>
    </>
  )
}

export function PgBrinGin() {
  const [kind, setKind] = useState<'brin' | 'gin'>('brin')
  return (
    <VisualFrame id="pg-brin-gin">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Index type" options={KIND_OPTIONS} value={kind} onChange={setKind} />
          </div>
          {kind === 'brin' ? <Brin still={reducedMotion} /> : <Gin still={reducedMotion} />}
        </>
      )}
    </VisualFrame>
  )
}
