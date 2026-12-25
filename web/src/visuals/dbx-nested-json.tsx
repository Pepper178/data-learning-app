import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  evaluate,
  expression,
  leaves,
  linesOf,
  MACHINE,
  opened,
  raw,
  type Form,
  type NestedState,
} from './models/dbx-nested-json'
import {
  exploded,
  FITS,
  ORDER_TOTAL,
  PICKS,
  RAW_LINES,
  WALKS,
  type Fit,
  type Pick,
  type Walk,
} from './models/dbx-nested-views'
import { PredictOnce } from './predict-once'

const AS: Record<Form, string> = {
  string: 'a JSON string',
  struct: 'a struct',
  variant: 'a VARIANT',
}

function Result({ s }: { s: NestedState }) {
  const lines = linesOf(s)
  if (s.lines !== null)
    return (
      <Place name="Result: one row per item" stack empty="error: a STRING cannot be exploded">
        {lines.map((l, i) => (
          <Token
            key={`${l.order}-${i}`}
            id={`line-${l.order}-${i}`}
            rev={s.lines ?? ''}
            from={`raw-${l.order}`}
            {...(l.item === null ? { state: 'waiting', word: 'kept, no item' } : { state: 'new' })}
          >
            order {l.order}, sku {l.item ?? 'NULL'}
          </Token>
        ))}
      </Place>
    )
  const r = s.read && evaluate(opened(s), s.form, s.read)
  return (
    <Place name="Result" stack empty="nothing read yet">
      {s.read && r && (
        <Token
          id="result"
          rev={`${s.form}-${s.read}`}
          {...('error' in r
            ? { state: 'failed', word: 'error' }
            : r.value === null
              ? { state: 'waiting', word: 'NULL' }
              : { state: 'new', word: r.type })}
        >
          {expression(s.form, s.read)}
          <br />
          {'error' in r ? r.error : (r.value ?? 'no such name')}
        </Token>
      )}
    </Place>
  )
}

function NestedScene({ s, still }: { s: NestedState; still: boolean }) {
  const order = opened(s)
  const wanted = s.read?.toLowerCase()
  const r = s.read && evaluate(order, s.form, s.read)
  const hit = r && 'value' in r && r.value !== null
  const parsed = leaves(order, s.form)
  const dropped = leaves(order, 'variant').filter((l) => !parsed.some((p) => p.path === l.path))
  return (
    <Scene still={still}>
      <Place name="bronze.orders_raw, column raw" kind="store" stack>
        {s.orders.map((o) => (
          <Token
            key={o.id}
            id={`raw-${o.id}`}
            {...(o === order && { state: 'active', word: 'opened below' })}
          >
            order {o.id}: <code>{raw(o)}</code>
          </Token>
        ))}
      </Place>
      <Place name={`Order ${order.id} as ${AS[s.form]}`} stack>
        {s.form === 'string' ? (
          <Token id="whole" word="STRING">
            one text of {raw(order).length} characters
          </Token>
        ) : (
          <>
            {parsed.map((l) => (
              <Token
                key={l.path}
                id={l.path}
                rev={`${s.form}-${order.id}`}
                from={`raw-${order.id}`}
                {...(hit && l.path.toLowerCase() === wanted
                  ? { state: 'active', word: l.type }
                  : { word: l.type })}
              >
                {l.path}: <strong>{l.value}</strong>
              </Token>
            ))}
            {dropped.map((l) => (
              <Token key={l.path} id={l.path} state="stale" word="not in the schema, dropped">
                {l.path}
              </Token>
            ))}
          </>
        )}
      </Place>
      <Result s={s} />
    </Scene>
  )
}

export default function DbxNestedJson() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const lines = linesOf(s)
  const kept = new Set(lines.map((l) => l.order)).size
  return (
    <VisualFrame id="dbx-nested-json">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Open the string as"
            options={[
              { value: 'string', label: 'raw string' },
              { value: 'struct', label: 'from_json, a struct' },
              { value: 'variant', label: 'parse_json, a VARIANT' },
            ]}
            value={s.form}
            onChange={(form) => sim.send({ type: 'parse', form })}
          />
          <SimColumns
            side={
              <>
                <CodePanel label="Databricks SQL (shortened)" lines={code(s)} />
                <div className="readouts">
                  <Readout
                    value={s.lines === null ? '…' : String(lines.length)}
                    label="rows after the explode"
                  />
                  <Readout
                    value={s.lines === null ? '…' : `${kept} of ${s.orders.length}`}
                    label="orders still there"
                    tone={s.lines === null ? 'neutral' : kept < s.orders.length ? 'bad' : 'good'}
                  />
                </div>
                <p className="viz__note">
                  The schema names customer.id BIGINT, customer.city STRING, and items as an array
                  of sku STRING and qty INT. Example orders.
                </p>
              </>
            }
          >
            <NestedScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Read one path"
              actions={[
                { label: 'customer.city', event: { type: 'read', path: 'customer.city' } },
                { label: 'Customer.City', event: { type: 'read', path: 'Customer.City' } },
                { label: 'items[0].sku', event: { type: 'read', path: 'items[0].sku' } },
                { label: 'items[*].sku', event: { type: 'read', path: 'items[*].sku' } },
                { label: 'coupon', event: { type: 'read', path: 'coupon' } },
              ]}
            />
            <SimActions
              sim={sim}
              label="One row per item"
              actions={[
                { label: 'explode', event: { type: 'explode', outer: false } },
                { label: 'explode_outer', event: { type: 'explode', outer: true } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'An order with a new field arrives', event: { type: 'arrive' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the lines a path passes, and what it returns. */
export function JsonPathWalk() {
  const [walk, setWalk] = useState<Walk>('raw:customer.address.city')
  const w = WALKS[walk]
  return (
    <VisualFrame id="json-path-walk">
      {() => (
        <>
          <Choice
            label="Path"
            options={(Object.keys(WALKS) as Walk[]).map((value) => ({ value, label: value }))}
            value={walk}
            onChange={setWalk}
          />
          <CodePanel
            label="One value of the string column raw"
            lines={RAW_LINES}
            current={w.lines}
          />
          <Say>
            Returns <strong>{w.result}</strong>. {w.note}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the same record through from_json and parse_json. */
export function SchemaFit() {
  const [fit, setFit] = useState<Fit>('extra')
  const f = FITS[fit]
  return (
    <VisualFrame id="json-schema-fit">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The customer in this record"
            options={(Object.keys(FITS) as Fit[]).map((value) => ({
              value,
              label: FITS[value].label,
            }))}
            value={fit}
            onChange={setFit}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="raw, the string" kind="store">
                <Token id="raw">{f.json}</Token>
              </Place>
              <Place name="from_json with id BIGINT, city STRING">
                <Token
                  id="struct"
                  {...(fit === 'fits'
                    ? { word: 'complete' }
                    : { state: 'failed', word: fit === 'extra' ? 'field lost' : 'value lost' })}
                >
                  {f.struct}
                </Token>
              </Place>
              <Place name="parse_json, a VARIANT">
                <Token id="variant" word="complete">
                  {f.variant}
                </Token>
              </Place>
            </Scene>
          </div>
          <Say>{f.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: columns of the order repeat on every exploded row. */
export function ExplodeRepeats() {
  const [items, setItems] = useState(3)
  const { rows, sum } = exploded(items)
  return (
    <VisualFrame id="explode-repeats">
      {() => (
        <>
          <Slider label="Items in order 7" min={0} max={5} value={items} onChange={setItems} />
          <Rows
            head={['id', 'total', 'item']}
            rows={
              rows === 0
                ? [['no row', '', '']]
                : Array.from({ length: rows }, (_, i) => [
                    '7',
                    String(ORDER_TOTAL),
                    `item ${i + 1}`,
                  ])
            }
          />
          <Say>
            The order is worth {ORDER_TOTAL}, but sum(total) after the explode is{' '}
            <strong>{sum}</strong>.{' '}
            {rows === 0
              ? 'With no items there is no row to sum.'
              : rows === 1
                ? 'With one item it happens to be right.'
                : `The total is repeated on all ${rows} rows. Sum order columns before you explode.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: from a source and a need to a method. */
export function IngestPicker() {
  const [pick, setPick] = useState<Pick>('stream')
  const p = PICKS[pick]
  return (
    <VisualFrame id="ingest-picker">
      {() => (
        <>
          <Choice
            label="Source and need"
            options={(Object.keys(PICKS) as Pick[]).map((value) => ({
              value,
              label: PICKS[value].label,
            }))}
            value={pick}
            onChange={setPick}
          />
          <Rows
            head={['Method', p.method]}
            rows={[
              ['starts with', p.first],
              ['why', p.why],
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
