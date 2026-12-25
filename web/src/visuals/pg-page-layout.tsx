import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { startAt } from './kit/sim'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  ctid,
  currentLines,
  freeBytes,
  HEADER_BYTES,
  heap,
  num,
  PAGE_BYTES,
  POINTER_BYTES,
  rowsPerPage,
  TUPLE_BYTES,
  WHERE,
  type Fillfactor,
  type HeapPage,
  type HeapState,
  type IndexEntry,
  type Item,
} from './models/pg-page-layout'
import {
  FILE_PAGES,
  INT_COLUMNS,
  reads,
  rounds,
  rowOf,
  toast,
  VALUE_BYTES,
} from './models/pg-page-views'

function itemState(i: Item): { state?: PartState; word?: string } {
  switch (i.kind) {
    case 'normal':
      return i.xmax === null
        ? i.heapOnly
          ? { word: 'live, heap-only' }
          : { word: 'live' }
        : { state: 'waiting', word: 'dead' }
    case 'redirect':
      return { word: 'redirect' }
    case 'dead':
      return { state: 'stale', word: 'dead pointer' }
    case 'unused':
      return { state: 'stale', word: 'unused' }
  }
}

function itemText(i: Item): string {
  switch (i.kind) {
    case 'normal':
      return `product ${i.product}, qty ${i.qty}, xmin ${i.xmin}${i.xmax === null ? '' : `, xmax ${i.xmax}`}`
    case 'redirect':
      return `line pointer ${i.to}`
    case 'dead':
      return 'no version left'
    case 'unused':
      return 'free to use again'
  }
}

/** Where the bytes of the page go: pointers at the start, free space, versions at the end. */
function ByteBar({ page }: { page: HeapPage }) {
  const versions = page.items.filter((i) => i.kind === 'normal').length * TUPLE_BYTES
  return (
    <div className="memory-bar" aria-hidden="true">
      <span
        className="sw-cat-2"
        style={{ flexGrow: HEADER_BYTES + page.items.length * POINTER_BYTES }}
      />
      <span className="sw-off" style={{ flexGrow: freeBytes(page) }} />
      <span className="sw-cat-1" style={{ flexGrow: versions }} />
    </div>
  )
}

function PagePlace({ s, n }: { s: HeapState; n: number }) {
  const page = s.pages[n]
  if (!page) return null
  return (
    <Place name={`Page ${n}`} kind="store" stack word={`${num(freeBytes(page))} bytes free`}>
      <ByteBar page={page} />
      {page.items.map((item, i) => {
        const at = { page: n, lp: i + 1 }
        const onPath = s.path.some((a) => a.page === n && a.lp === i + 1)
        const shown = itemState(item)
        return (
          <Token
            key={i}
            id={ctid(at)}
            rev={JSON.stringify(item)}
            {...shown}
            {...(onPath && { state: 'active', word: `${shown.word}, followed` })}
          >
            <strong>{i + 1}</strong> → {itemText(item)}
          </Token>
        )
      })}
    </Place>
  )
}

function IndexPlace({
  name,
  unit,
  entries,
}: {
  name: string
  unit: string
  entries: readonly IndexEntry[]
}) {
  return (
    <Place name={name} kind="store">
      {entries.map((e) => (
        <Token
          key={`${e.key} ${ctid(e.at)}`}
          id={`${name} ${e.key} ${ctid(e.at)}`}
          from={ctid(e.at)}
        >
          {unit} {e.key} → {ctid(e.at)}
        </Token>
      ))}
    </Place>
  )
}

function HeapScene({ s, still }: { s: HeapState; still: boolean }) {
  return (
    <Scene still={still}>
      <IndexPlace name="Index on product_id" unit="product" entries={s.byProduct} />
      {s.byQty && <IndexPlace name="Index on qty" unit="qty" entries={s.byQty} />}
      <p className="viz__stage">Table inventory · line pointer → row version</p>
      <div className="boxes boxes--3">
        {s.pages.map((_page, n) => (
          <PagePlace key={n} s={s} n={n} />
        ))}
      </div>
    </Scene>
  )
}

const FACTORS = [
  { value: '100', label: '100 (default)' },
  { value: '70', label: '70' },
] as const

function Simulation({ fillfactor, still }: { fillfactor: Fillfactor; still: boolean }) {
  const [machine] = useState(() => heap(fillfactor))
  const sim = useSim(machine)
  const s = sim.state
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="What runs" lines={code(s)} current={currentLines(sim.event)} />
          <div className="readouts">
            <Readout value={String(s.updates)} label="updates (n_tup_upd)" />
            <Readout
              value={String(s.hot)}
              label="of them HOT (n_tup_hot_upd)"
              tone={s.hot < s.updates ? 'bad' : 'neutral'}
            />
            <Readout
              value={String(s.byProduct.length + (s.byQty?.length ?? 0))}
              label="index entries"
            />
          </div>
          <p className="viz__note">
            Example sizes: each version takes {num(TUPLE_BYTES)} bytes with its header, so a page
            fills up quickly. The bar shows pointers at the start, free space, and versions at the
            end of the page.
          </p>
        </>
      }
    >
      <HeapScene s={s} still={still} />
      <SimPlayer sim={sim} />
      {s.question && (
        <Predict
          question={`UPDATE product 7 needs ${num(TUPLE_BYTES)} bytes. Where does the new version go?`}
          options={WHERE}
          answer={s.question.answer}
          prediction={s.question.prediction}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={s.question.revealed}
          why={s.question.why}
        />
      )}
      <SimActions
        sim={sim}
        label="Write"
        actions={[
          { label: 'UPDATE product 7', event: { type: 'update', product: 7 } },
          { label: 'UPDATE product 8', event: { type: 'update', product: 8 } },
          { label: 'DELETE product 9', event: { type: 'delete', product: 9 } },
          { label: 'INSERT a product', event: { type: 'insert' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Read and clean up"
        actions={[
          { label: 'SELECT product 7', event: { type: 'select', product: 7 } },
          { label: 'VACUUM', event: { type: 'vacuum' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Break HOT"
        actions={[
          {
            label: s.byQty ? 'DROP INDEX on qty' : 'CREATE INDEX on qty',
            event: { type: 'qty-index' },
          },
        ]}
      />
    </SimColumns>
  )
}

export default function PgPageLayout() {
  const [factor, setFactor] = useState<'100' | '70'>('70')
  return (
    <VisualFrame id="pg-page-layout">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="fillfactor" options={FACTORS} value={factor} onChange={setFactor} />
          </div>
          <Simulation key={factor} fillfactor={factor === '70' ? 70 : 100} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

export function PgHeapRead() {
  const sim = useSim(reads)
  const { read, query } = sim.state
  return (
    <VisualFrame id="pg-heap-read">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Shared buffers (memory)" empty="no page loaded yet">
              {read.map((n) => (
                <Token
                  key={`${query} ${n}`}
                  id={`buffer-${n}`}
                  rev={query ?? ''}
                  from={`file-${n}`}
                >
                  page {n}, all 8 kB
                </Token>
              ))}
            </Place>
            <Place name="Disk: file of table orders" kind="store">
              {FILE_PAGES.map((n) => (
                <Token
                  key={n}
                  id={`file-${n}`}
                  {...(read.includes(n) && { state: 'active', word: 'read' })}
                >
                  page {n}: about 65 rows
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim
            sim={sim}
            label="Run"
            actions={[
              { label: 'SELECT one order', event: { type: 'one' as const } },
              { label: 'SELECT count(*)', event: { type: 'count' as const } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

export function PgTupleWidth() {
  const [index, setIndex] = useState(1)
  const ints = INT_COLUMNS[index] ?? 1
  const { data, overhead, perPage } = rowOf(ints)
  return (
    <VisualFrame id="pg-tuple-width">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Columns of type int in the row"
              min={0}
              max={INT_COLUMNS.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => String(INT_COLUMNS[i])}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name="One row on the page" kind="store">
              <Token id="pointer">line pointer: 4 bytes</Token>
              <Token id="header">tuple header, rounded up: 24 bytes</Token>
              <Token id="data" tone="cat-1">
                your data: {data} bytes
              </Token>
              {overhead > 28 && <Token id="padding">padding: {overhead - 28} bytes</Token>}
            </Place>
          </Scene>
          <div className="readouts">
            <Readout value={num(perPage)} label="rows fit on one 8 kB page" />
            <Readout
              value={`${Math.round((overhead / (data + overhead)) * 100)} %`}
              label="of the space is not your data"
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

const chain = startAt(
  heap(70),
  [],
  'The index points at line pointer 1 of page 0. Update product 7, then look it up again: does the index still find it?',
)

export function PgUpdateHot() {
  const sim = useSim(chain)
  return (
    <VisualFrame id="pg-update-hot">
      {({ reducedMotion }) => (
        <>
          <HeapScene s={sim.state} still={reducedMotion} />
          <MiniSim
            sim={sim}
            label="Do"
            actions={[
              { label: 'UPDATE product 7', event: { type: 'update', product: 7 } },
              { label: 'SELECT product 7', event: { type: 'select', product: 7 } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const TOAST_QUERIES = [
  { value: 'small', label: 'SELECT id, name, price' },
  { value: 'all', label: 'SELECT *' },
] as const

export function PgToast() {
  const [index, setIndex] = useState(3)
  const [text, setText] = useState(true)
  const [query, setQuery] = useState<'small' | 'all'>('small')
  const bytes = VALUE_BYTES[index] ?? 500
  const t = toast(bytes, text ? 3 : 1)
  const read = query === 'all' && t.chunks > 0
  return (
    <VisualFrame id="pg-toast">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Size of products.description"
              min={0}
              max={VALUE_BYTES.length - 1}
              value={index}
              onChange={setIndex}
              format={(i) => `${num(VALUE_BYTES[i] ?? 0)} bytes`}
            />
            <Toggle label="Compresses to a third" pressed={text} onChange={setText} />
          </div>
          <div className="controls">
            <Choice label="Query" options={TOAST_QUERIES} value={query} onChange={setQuery} />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Table products" kind="store" state="active" word="read">
                <Token id="row">
                  id, name, price: 100 bytes
                  <br />
                  description:{' '}
                  {t.chunks > 0
                    ? '18-byte pointer'
                    : `${num(t.inline)} bytes${t.compressed ? ', compressed' : ''}`}
                </Token>
              </Place>
              <Place
                name="TOAST table"
                kind="store"
                empty="no chunk for this row"
                {...(t.chunks > 0 &&
                  (read ? { state: 'active', word: 'read' } : { word: 'not read' }))}
              >
                {t.chunks > 0 && (
                  <Token id="chunks" rev={t.chunks} from="row">
                    {num(t.chunks)} {t.chunks === 1 ? 'chunk' : 'chunks'} of up to 1,996 bytes
                    {t.compressed && ', compressed'}
                  </Token>
                )}
              </Place>
            </div>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {t.chunks > 0
              ? `Even ${t.compressed ? 'compressed' : 'as it is'}, the row is over 2 kB, so the value moves out. ${read ? `SELECT * must fetch ${t.chunks === 1 ? 'the chunk' : 'all chunks'} for each row.` : 'This query never touches the TOAST table.'}`
              : t.compressed
                ? 'Compressed, the row is under 2 kB, so the value stays in the main table.'
                : 'The row is under 2 kB, so nothing happens to it.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LOAD = { '100': rounds(100), '70': rounds(70), '50': rounds(50) } as const
type LoadFactor = keyof typeof LOAD
const LOAD_OPTIONS = (['100', '70', '50'] as const).map((value) => ({ value, label: value }))

function Fillfactors({ factor, still }: { factor: LoadFactor; still: boolean }) {
  const sim = useSim(LOAD[factor])
  const s = sim.state
  return (
    <>
      <Scene still={still}>
        <div className="boxes">
          {s.pages.map((page, n) => (
            <Place
              key={n}
              name={`Page ${n}`}
              kind="store"
              word={`${num(freeBytes(page))} bytes free`}
            >
              <Token id={`live-${n}`} rev={s.updates}>
                {page.items.filter((i) => i.kind === 'normal' && i.xmax === null).length} live rows
              </Token>
              <Token id={`dead-${n}`} rev={s.updates}>
                {page.items.filter((i) => i.kind === 'normal' && i.xmax !== null).length} dead
                versions
              </Token>
            </Place>
          ))}
        </div>
      </Scene>
      <MiniSim
        sim={sim}
        label="Do"
        actions={[{ label: 'Update every product once', event: { type: 'round' as const } }]}
      />
      <div className="readouts">
        <Readout value={`${s.hot} of ${s.updates}`} label="updates were HOT" />
        <Readout
          value={num(Math.ceil(100_000 / rowsPerPage(s.fillfactor)))}
          label="pages to store 100,000 such rows"
        />
      </div>
    </>
  )
}

export function PgFillfactor() {
  const [factor, setFactor] = useState<LoadFactor>('100')
  return (
    <VisualFrame id="pg-fillfactor">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="fillfactor" options={LOAD_OPTIONS} value={factor} onChange={setFactor} />
          </div>
          <Fillfactors key={factor} factor={factor} still={reducedMotion} />
          <p className="viz__note">
            Example: large rows of {num(TUPLE_BYTES)} bytes, so a page of {num(PAGE_BYTES)} bytes
            holds only a few.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
