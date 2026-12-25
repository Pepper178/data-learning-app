import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  kept,
  MACHINE,
  orders,
  partition,
  text,
  type DedupeState,
  type Method,
  type Row,
} from './models/dedupe-window'
import { PredictOnce } from './predict-once'

const METHODS: readonly { value: Method; label: string }[] = [
  { value: 'window', label: 'row_number() window' },
  { value: 'dropDuplicates', label: 'dropDuplicates' },
  { value: 'distinct', label: 'distinct()' },
]

function EventToken({ s, row, rn }: { s: DedupeState; row: Row; rn?: number }) {
  const numbered = s.method === 'window' && (s.stage === 'numbered' || s.stage === 'done')
  const out = s.stage === 'done' && !kept(s).includes(row)
  return (
    <Token
      id={row.id}
      rev={`${s.stage}-${s.run}`}
      {...(out
        ? { state: 'stale', word: 'dropped' }
        : s.stage === 'done'
          ? { state: 'new', word: 'kept' }
          : {})}
    >
      {numbered && <strong>rn {rn} · </strong>}
      {text(row)} · seq {row.seq}
    </Token>
  )
}

function DedupeScene({ s, still }: { s: DedupeState; still: boolean }) {
  const grouped = s.method === 'window' && s.stage !== 'start'
  return (
    <Scene still={still}>
      {grouped ? (
        orders(s).map((o) => (
          <Place key={o} name={`Partition order_id = ${o}`} stack>
            {partition(s, o).map((row, i) => (
              <EventToken key={row.id} s={s} row={row} rn={i + 1} />
            ))}
          </Place>
        ))
      ) : (
        <Place name="events" stack>
          {s.rows.map((row) => (
            <EventToken key={row.id} s={s} row={row} />
          ))}
        </Place>
      )}
    </Scene>
  )
}

export default function DedupeWindow() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const done = s.stage === 'done'
  const rows = kept(s)
  const o1 = rows.filter((r) => r.order === 'o1')
  const { lines, current } = code(s)
  return (
    <VisualFrame id="dedupe-window">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Method"
            options={METHODS}
            value={s.method}
            onChange={(method) => sim.send({ type: 'method', method })}
          />
          <SimColumns
            side={
              <>
                <CodePanel label="PySpark" lines={lines} current={current} />
                <div className="readouts">
                  <Readout value={done ? String(rows.length) : '…'} label="rows kept" />
                  <Readout
                    value={done ? o1.map((r) => r.status).join(' and ') : '…'}
                    label="status kept for o1"
                  />
                </div>
                <p className="viz__note">Example events. Run {s.run}.</p>
              </>
            }
          >
            <DedupeScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[
                { label: 'A refund arrives at 09:05', event: { type: 'tie' } },
                { label: 'Run it again', event: { type: 'rerun' } },
              ]}
            />
            <SimActions
              sim={sim}
              label="Repair"
              actions={[{ label: 'Add seq to orderBy', event: { type: 'tiebreak' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}
