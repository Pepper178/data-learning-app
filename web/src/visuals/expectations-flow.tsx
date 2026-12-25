import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  BEFORE,
  code,
  dropped,
  failures,
  MACHINE,
  RULES,
  staged,
  verdict,
  type Action,
  type FlowState,
  type InRow,
} from './models/expectations-flow'
import { PredictOnce } from './predict-once'

const ACTIONS: readonly { value: Action; label: string }[] = [
  { value: 'warn', label: 'warn' },
  { value: 'drop', label: 'DROP ROW' },
  { value: 'fail', label: 'FAIL UPDATE' },
]

const text = (r: InRow) => `${r.key} · id ${r.id ?? 'NULL'} · amount ${r.amount}`

function FlowScene({ s, still }: { s: FlowState; still: boolean }) {
  const committed = s.status === 'committed'
  return (
    <Scene still={still}>
      <Place name="Incoming rows" stack>
        {s.rows.map((r, i) => {
          const out = verdict(s.actions, r)
          return (
            <Token
              key={r.key}
              id={`in-${r.key}`}
              {...(i >= s.checked
                ? {}
                : out === 'stops the update'
                  ? { state: 'failed', word: out }
                  : out === 'dropped'
                    ? { state: 'stale', word: out }
                    : { state: 'active', word: out === 'written' ? 'passes' : out })}
            >
              {text(r)}
            </Token>
          )
        })}
      </Place>
      {!committed && (
        <Place
          name="This update, not committed"
          stack
          empty={s.status === 'failed' ? 'rolled back' : 'no rows yet'}
          {...(s.status === 'failed' && { state: 'failed', word: 'failed' })}
        >
          {s.status === 'running' &&
            staged(s).map((r) => (
              <Token key={r.key} id={r.key} from={`in-${r.key}`}>
                {r.key}
              </Token>
            ))}
        </Place>
      )}
      <Place name="Table silver_payments" kind="store" stack>
        {BEFORE.map((k) => (
          <Token key={k} id={k} word="from before">
            {k}
          </Token>
        ))}
        {committed &&
          staged(s).map((r) => (
            <Token key={r.key} id={r.key} state="new">
              {r.key}
            </Token>
          ))}
      </Place>
      <Place name="Event log" kind="store" stack empty="no counts recorded">
        {committed && (
          <>
            {RULES.filter((rule) => s.actions[rule] !== 'fail').map((rule) => (
              <Token key={rule} id={rule}>
                {rule}: {failures(s, rule)} failed
              </Token>
            ))}
            <Token id="dropped">dropped rows: {dropped(s).length}</Token>
          </>
        )}
        {s.status === 'failed' && (
          <Token id="error" state="failed">
            update failed
          </Token>
        )}
      </Place>
    </Scene>
  )
}

export default function ExpectationsFlow() {
  const sim = useSim(MACHINE, 2000)
  const { s } = sim.state
  const added = s.status === 'committed' ? staged(s).length : 0
  return (
    <VisualFrame id="expectations-flow">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            {RULES.map((rule) => (
              <Choice
                key={rule}
                label={`${rule}: on violation`}
                options={ACTIONS}
                value={s.actions[rule]}
                onChange={(action) => sim.send({ type: 'action', rule, action })}
              />
            ))}
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="The expectations" lines={code(s.actions)} />
                <div className="readouts">
                  <Readout value={String(added)} label="rows added" />
                  <Readout
                    value={s.status}
                    label="update"
                    tone={s.status === 'failed' ? 'bad' : 'neutral'}
                  />
                </div>
                <p className="viz__note">Example rows.</p>
              </>
            }
          >
            <FlowScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Repair"
              actions={[{ label: 'Fix the source rows', event: { type: 'fix' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}
