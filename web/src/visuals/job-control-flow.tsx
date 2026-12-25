import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  focusLine,
  loadResult,
  MACHINE,
  REGIONS,
  RUN_IF,
  runIf,
  upstream,
  type FlowState,
  type RunIf,
  type Settings,
  type Verdict,
} from './models/job-control-flow'
import { PredictOnce } from './predict-once'

const conditions = (ids: readonly RunIf[]) => ids.map((value) => ({ value, label: RUN_IF[value] }))

const look = (verdict: Verdict): PartState =>
  verdict === 'runs' ? 'new' : verdict === 'Excluded' ? 'stale' : 'failed'

function FlowScene({ s, still }: { s: FlowState; still: boolean }) {
  const load = loadResult(s)
  const [, loop] = upstream(s)
  const passed = s.phase === 'loop' || s.phase === 'wrap' || s.phase === 'done'
  const skipped = passed && load === 'failed'
  return (
    <Scene still={still}>
      <Place
        name="load"
        kind="process"
        word={load ?? (s.attempts.length === 0 ? 'ready' : 'running')}
        {...(load === 'failed' && { state: 'failed' as const })}
        stack
        empty="no attempt yet"
      >
        {s.attempts.map((a, i) => (
          <Token
            key={i}
            id={`attempt-${i}`}
            rev={a}
            state={a === 'running' ? 'active' : a === 'failed' ? 'failed' : 'idle'}
            word={a}
          >
            attempt {i + 1}
          </Token>
        ))}
      </Place>
      <Place
        name="has_rows"
        kind="process"
        {...(skipped
          ? { state: 'failed' as const, word: 'upstream failed' }
          : { word: s.branch ?? 'waiting' })}
      >
        <Token id="condition" rev={s.branch ?? ''}>
          {s.branch ? `${s.rows} > 0 → ${s.branch}` : '{{tasks.load.values.n}} > 0'}
        </Token>
      </Place>
      <Place
        name="per_region"
        kind="process"
        stack
        {...(skipped
          ? { state: 'failed' as const, word: 'upstream failed' }
          : s.branch === 'false'
            ? { word: 'excluded' }
            : { word: `${s.finished} of ${REGIONS.length} done` })}
      >
        {REGIONS.map((r, i) => {
          const state =
            s.branch === 'false' || skipped
              ? 'not run'
              : i < s.finished
                ? 'done'
                : i < s.finished + s.running
                  ? 'running'
                  : 'waiting'
          return (
            <Token
              key={r}
              id={`region-${r}`}
              rev={state}
              state={state === 'running' ? 'active' : state === 'not run' ? 'stale' : 'idle'}
              word={state}
            >
              region = {r}
            </Token>
          )
        })}
      </Place>
      <Place name="wrap_up" kind="process" word={s.wrap ?? 'waiting'}>
        <Token id="wrap" rev={s.wrap ?? ''} {...(s.wrap && { state: look(s.wrap) })} word="">
          after load and per_region
          {s.wrap && ` (${upstream(s)[0]}, ${loop})`}
        </Token>
      </Place>
    </Scene>
  )
}

export default function JobControlFlow() {
  const sim = useSim(MACHINE, 1800)
  const { s } = sim.state
  const set = (change: Partial<Settings>) => sim.send({ type: 'set', ...s, ...change })
  return (
    <VisualFrame id="job-control-flow">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Retries on load"
              options={[
                { value: '0', label: 'none' },
                { value: '2', label: '2' },
              ]}
              value={String(s.retries)}
              onChange={(v) => set({ retries: v === '0' ? 0 : 2 })}
            />
            <Choice<Settings['fails']>
              label="load fails"
              options={[
                { value: 'never', label: 'never' },
                { value: 'once', label: 'once' },
                { value: 'always', label: 'every time' },
              ]}
              value={s.fails}
              onChange={(fails) => set({ fails })}
            />
            <Choice
              label="New rows"
              options={[
                { value: '120', label: '120' },
                { value: '0', label: '0' },
              ]}
              value={String(s.rows)}
              onChange={(v) => set({ rows: v === '0' ? 0 : 120 })}
            />
            <Choice
              label="For each concurrency"
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '4', label: '4' },
              ]}
              value={String(s.concurrency)}
              onChange={(v) => set({ concurrency: Number(v) as Settings['concurrency'] })}
            />
            <Choice<RunIf>
              label="wrap_up Run if"
              options={conditions([
                'ALL_SUCCESS',
                'NONE_FAILED',
                'ALL_DONE',
                'AT_LEAST_ONE_FAILED',
              ])}
              value={s.condition}
              onChange={(condition) => set({ condition })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="Job YAML (excerpt)" lines={code(s)} current={focusLine(s)} />
                <div className="readouts">
                  <Readout value={String(s.attempts.length)} label="attempts of load" />
                  <Readout value={String(s.rounds)} label="rounds of iterations" />
                </div>
              </>
            }
          >
            <FlowScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'The running attempt fails', event: { type: 'fail' } }]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: each retry is one more attempt from the start. */
export function RetryAttempts() {
  const [retries, setRetries] = useState(1)
  const needed = 3
  const attempts = Math.min(retries + 1, needed)
  return (
    <VisualFrame id="retry-attempts">
      {({ reducedMotion }) => (
        <>
          <Slider label="max_retries" min={0} max={4} value={retries} onChange={setRetries} />
          <Scene still={reducedMotion}>
            <Place name="Task export_partner" kind="process" stack>
              {Array.from({ length: attempts }, (_, i) => (
                <Token
                  key={i}
                  id={`try-${i}`}
                  state={i === needed - 1 ? 'new' : 'failed'}
                  word={i === needed - 1 ? 'succeeded' : 'failed'}
                >
                  attempt {i + 1}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            The partner's server is down for the first two calls.{' '}
            {attempts < needed
              ? `With max_retries ${retries} the task ends failed after ${attempts === 1 ? 'one attempt' : `${attempts} attempts`}.`
              : `With max_retries ${retries} the third attempt succeeds, and no more are made.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one condition over two upstream tasks. */
export function RunIfEvaluator() {
  const [condition, setCondition] = useState<RunIf>('ALL_SUCCESS')
  const [failed, setFailed] = useState(true)
  const b = failed ? 'failed' : 'succeeded'
  const verdict = runIf(condition, ['succeeded', b])
  return (
    <VisualFrame id="run-if-evaluator">
      {({ reducedMotion }) => (
        <>
          <Toggle label="load_b fails" pressed={failed} onChange={setFailed} />
          <Choice<RunIf>
            label="publish: Run if"
            options={conditions([
              'ALL_SUCCESS',
              'AT_LEAST_ONE_SUCCESS',
              'AT_LEAST_ONE_FAILED',
              'ALL_FAILED',
            ])}
            value={condition}
            onChange={setCondition}
          />
          <Scene still={reducedMotion}>
            <Place name="Upstream" stack>
              <Token id="a" word="succeeded">
                load_a
              </Token>
              <Token id="b" rev={b} state={failed ? 'failed' : 'idle'} word={b}>
                load_b
              </Token>
            </Place>
            <Place name="publish" kind="process">
              <Token id="publish" rev={verdict} state={look(verdict)} word={verdict}>
                publish
              </Token>
            </Place>
          </Scene>
          <Say>
            {verdict === 'runs'
              ? 'The condition holds, so publish runs.'
              : verdict === 'Excluded'
                ? 'The condition does not hold. A failure condition leaves the task Excluded.'
                : 'The condition does not hold, so publish is Upstream failed.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the value picks the branch. */
export function IfElseBranch() {
  const [bad, setBad] = useState(3)
  const yes = bad > 5
  return (
    <VisualFrame id="if-else-branch">
      {({ reducedMotion }) => (
        <>
          <Slider label="Bad rows found" min={0} max={10} value={bad} onChange={setBad} />
          <Scene still={reducedMotion}>
            <Place name="If/else too_many" kind="process" word={String(yes)}>
              <Token id="test" rev={bad}>
                {bad} &gt; 5 → {String(yes)}
              </Token>
            </Place>
            <Place name="outcome true">
              <Token id="stop" state={yes ? 'active' : 'stale'} word={yes ? 'runs' : 'excluded'}>
                quarantine
              </Token>
            </Place>
            <Place name="outcome false">
              <Token id="go" state={yes ? 'stale' : 'active'} word={yes ? 'excluded' : 'runs'}>
                publish
              </Token>
            </Place>
          </Scene>
          <Say>
            Exactly one side runs. The excluded side is not a failure. Task names are examples.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

const TABLES = [
  { table: 'orders', key: 'order_id' },
  { table: 'clients', key: 'client_id' },
  { table: 'items', key: 'sku' },
]

/** Learn step 4: what each iteration of a For each receives. */
export function ForEachInputs() {
  const [pick, setPick] = useState('0')
  const item = TABLES[Number(pick)] ?? TABLES[0]
  return (
    <VisualFrame id="for-each-inputs">
      {() => (
        <>
          <CodePanel
            label="inputs, a JSON array of objects"
            lines={TABLES.map((t) => `{"table":"${t.table}","key":"${t.key}"}`)}
            current={Number(pick)}
          />
          <Choice
            label="Iteration"
            options={TABLES.map((_, i) => ({ value: String(i), label: String(i + 1) }))}
            value={pick}
            onChange={setPick}
          />
          <Rows
            head={['The nested task has', 'It receives']}
            rows={[
              ['{{input.table}}', item?.table ?? ''],
              ['{{input.key}}', item?.key ?? ''],
            ]}
          />
          <Say>One nested task, written once, runs for each of the three objects.</Say>
        </>
      )}
    </VisualFrame>
  )
}

const CHAIN = ['extract', 'load', 'model', 'report'] as const

/** Learn step 5: what a repair runs again. */
export function RepairRerunSet() {
  const [failed, setFailed] = useState<(typeof CHAIN)[number]>('model')
  const at = CHAIN.indexOf(failed)
  return (
    <VisualFrame id="repair-rerun-set">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The task that failed"
            options={CHAIN.map((value) => ({ value, label: value }))}
            value={failed}
            onChange={setFailed}
          />
          <Scene still={reducedMotion}>
            <Place name="The repair run" kind="process" stack>
              {CHAIN.map((t, i) => (
                <Token
                  key={t}
                  id={t}
                  rev={i < at ? 'kept' : 'again'}
                  state={i < at ? 'idle' : 'active'}
                  word={i < at ? 'kept' : 'runs again'}
                >
                  {t}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            A chain of four tasks. The repair runs {CHAIN.length - at} of them: {failed}
            {at < CHAIN.length - 1 ? ' and what depends on it' : ', and nothing depends on it'}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
