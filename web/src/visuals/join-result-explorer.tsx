import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  MACHINE,
  matches,
  plan,
  result,
  show,
  unmatched,
  type JoinState,
  type JoinType,
} from './models/join-result-explorer'
import { PredictOnce } from './predict-once'

const TYPES: readonly { value: JoinType; label: string }[] = [
  { value: 'inner', label: 'inner' },
  { value: 'left', label: 'left' },
  { value: 'cross', label: 'cross' },
]

function JoinScene({ s, still }: { s: JoinState; still: boolean }) {
  const current = s.orders[s.done - 1]
  const hits = current ? matches(s, current) : []
  return (
    <Scene still={still}>
      <Place name="orders" stack>
        {s.orders.map((o) => (
          <Token
            key={o.key}
            id={o.key}
            {...(o === current && { state: 'active', word: 'matching' })}
          >
            {o.order} · {show(o.id)} · {o.country}
          </Token>
        ))}
      </Place>
      <Place name="customers" stack>
        {s.customers.map((c) => (
          <Token
            key={c.key}
            id={c.key}
            {...(hits.includes(c) && { state: 'active', word: 'match' })}
          >
            {show(c.id)} · {c.country}
          </Token>
        ))}
      </Place>
      <Place name="Result" stack empty="no rows yet">
        {result(s).map((p) => (
          <Token
            key={`${p.order.key}-${p.customer?.key}`}
            id={`${p.order.key}-${p.customer?.key}`}
            from={p.order.key}
            {...(p.order === current && { state: 'new' })}
          >
            {p.order.order} + {p.customer ? `${show(p.customer.id)} ${p.customer.country}` : 'NULL'}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function JoinResultExplorer() {
  const sim = useSim(MACHINE, 2000)
  const { s } = sim.state
  return (
    <VisualFrame id="join-result-explorer">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Join type"
              options={TYPES}
              value={s.type}
              onChange={(how) => sim.send({ type: 'join', how })}
            />
            {s.type !== 'cross' && (
              <Toggle
                label="Also match on country"
                pressed={s.twoKeys}
                onChange={(two) => sim.send({ type: 'keys', two })}
              />
            )}
            <Toggle
              label="Broadcast customers"
              pressed={s.broadcast}
              onChange={(broadcast) => sim.send({ type: 'hint', broadcast })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="The join in PySpark" lines={code(s)} />
                <div className="readouts">
                  <Readout value={String(result(s).length)} label="result rows so far" />
                  <Readout value={String(unmatched(s))} label="orders with no match" />
                </div>
                <p className="viz__note">How Spark runs it: {plan(s)}.</p>
              </>
            }
          >
            <JoinScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[
                { label: 'Add a second c2', event: { type: 'duplicate' } },
                { label: 'Add NULL keys', event: { type: 'nulls' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}
