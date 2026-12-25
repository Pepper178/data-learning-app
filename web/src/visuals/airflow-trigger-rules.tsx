import { useMemo, useState } from 'react'

import { TaskGraph } from './airflow-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { PredictOnce } from './predict-once'

import {
  BRANCHES,
  branchNote,
  checksMachine,
  mapMachine,
  MOVES,
  pastMachine,
  RIGHT,
  type Branch,
  type ChecksEvent,
  type ChecksState,
  type MapEvent,
  type MapState,
  type PastEvent,
  type PastState,
} from './models/airflow-graph-views'
import {
  code,
  EDGES,
  graphMachine,
  ruleOf,
  RULES,
  runState,
  verdict,
  type End,
  type GraphConfig,
  type Rule,
  type Task,
  type TaskState,
  type Verdict,
} from './models/airflow-trigger-rules'

const ENDS = [
  { value: 'success', label: 'success' },
  { value: 'failed', label: 'failed' },
  { value: 'skipped', label: 'skipped' },
] as const
const RULE_OPTIONS = RULES.map((r) => ({ value: r, label: r }))

const STATE: Record<TaskState, PartState> = {
  none: 'idle',
  running: 'active',
  success: 'idle',
  failed: 'failed',
  upstream_failed: 'failed',
  skipped: 'stale',
}
const node = (id: string, state: TaskState, detail?: string) => ({
  id,
  state: STATE[state],
  word: state === 'none' ? 'no state' : state,
  ...(detail && { detail }),
})

const LAYERS: readonly (readonly Task[])[] = [
  ['extract'],
  ['load_eu', 'load_us'],
  ['report'],
  ['publish', 'cleanup'],
]

export default function AirflowTriggerRules() {
  const [eu, setEu] = useState<End>('failed')
  const [us, setUs] = useState<End>('success')
  const [rule, setRule] = useState<Rule>('all_success')
  const config = useMemo(() => ({ eu, us, rule }), [eu, us, rule])
  return (
    <VisualFrame id="airflow-trigger-rules">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="load_eu ends as" options={ENDS} value={eu} onChange={setEu} />
            <Choice label="load_us ends as" options={ENDS} value={us} onChange={setUs} />
            <Choice
              label="Trigger rule of report"
              options={RULE_OPTIONS}
              value={rule}
              onChange={setRule}
            />
          </div>
          <Graph key={`${eu} ${us} ${rule}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Graph({ config, still }: { config: GraphConfig; still: boolean }) {
  const machine = useMemo(() => graphMachine(config), [config])
  const sim = useSim(machine)
  const { s } = sim.state
  const run = runState(s)
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The DAG file (part)"
            lines={code(config.rule)}
            current={sim.event?.type === 'decide' && s.report !== 'none' ? [4, 5] : []}
          />
          <div className="readouts">
            <Readout
              value={run}
              label="state of the DAG run"
              tone={run === 'success' ? 'good' : run === 'failed' ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">
            cleanup uses all_done; extract, the loads and publish use the default rule, all_success.
            No task has retries in this example.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <TaskGraph
          layers={LAYERS.map((layer) =>
            layer.map((t) =>
              node(t, s[t], t === 'report' || t === 'cleanup' ? ruleOf(config, t) : undefined),
            ),
          )}
          edges={EDGES}
        />
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[{ label: 'report fails while it runs', event: { type: 'failReport' } }]}
      />
    </SimColumns>
  )
}

// Small views for the Learn steps of de9-airflow/04-dependencies-and-trigger-rules.

const VERDICT: Record<Verdict, { state: PartState; word: string }> = {
  wait: { state: 'waiting', word: 'waits' },
  run: { state: 'active', word: 'starts' },
  skipped: { state: 'stale', word: 'skipped' },
  upstream_failed: { state: 'failed', word: 'upstream_failed' },
}

/** Step 1: when each rule is decided, while two checks end one after the other. */
export function AirflowRuleTable() {
  const sim = useSim(checksMachine)
  const s = sim.state
  return (
    <VisualFrame id="airflow-rule-table">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Upstream tasks" stack>
                <Token id="rows" rev={s.rows} state={STATE[s.rows]} word={s.rows}>
                  check_rows
                </Token>
                <Token id="prices" rev={s.prices} state={STATE[s.prices]} word={s.prices}>
                  check_prices
                </Token>
              </Place>
              <Place name="Next task, by its trigger rule" stack>
                {RULES.map((rule) => {
                  const decision = verdict(rule, [s.rows, s.prices])
                  return (
                    <Token key={rule} id={rule} rev={decision} {...VERDICT[decision]}>
                      {rule}
                    </Token>
                  )
                })}
              </Place>
            </Scene>
          </div>
          <MiniSim<ChecksState, ChecksEvent>
            sim={sim}
            label="A check ends"
            actions={[
              { label: 'check_rows succeeds', event: 'rowsOk' },
              { label: 'check_prices succeeds', event: 'pricesOk' },
              { label: 'check_prices fails', event: 'pricesFail' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const BRANCH_OPTIONS = (Object.keys(BRANCHES) as Branch[]).map((value) => ({
  value,
  label: BRANCHES[value].label,
}))
const BRANCH_EDGES = [
  ['pick_format', 'load_csv'],
  ['pick_format', 'load_json'],
  ['load_csv', 'archive_csv'],
  ['load_json', 'index_json'],
] as const

/** Step 2: the returned id is followed, the rest is skipped, and the skip spreads. */
export function AirflowBranchSkip() {
  const [branch, setBranch] = useState<Branch>('csv')
  const csv = BRANCHES[branch].csv ? 'success' : 'skipped'
  const json = BRANCHES[branch].json ? 'success' : 'skipped'
  return (
    <VisualFrame id="airflow-branch-skip">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="pick_format returns"
            options={BRANCH_OPTIONS}
            value={branch}
            onChange={setBranch}
          />
          <Scene still={reducedMotion}>
            <TaskGraph
              layers={[
                [node('pick_format', 'success', '@task.branch')],
                [node('load_csv', csv), node('load_json', json)],
                [node('archive_csv', csv), node('index_json', json)],
              ]}
              edges={BRANCH_EDGES}
            />
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            {branchNote(branch)}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Step 3: one task in the file, as many instances as the list has items. */
export function AirflowMappedTasks() {
  const sim = useSim(mapMachine)
  const s = sim.state
  return (
    <VisualFrame id="airflow-mapped-tasks">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place
                name="list_new_files"
                stack
                word={s.files === null ? 'running' : 'success'}
                empty={s.files === 0 ? 'returned an empty list' : 'no result yet'}
              >
                {s.instances.map((_, i) => (
                  <Token key={i} id={`file-${i}`}>
                    in/shop_{i + 1}.csv
                  </Token>
                ))}
              </Place>
              <Place name="Instances of load" kind="store" stack>
                {s.instances.length === 0 ? (
                  <Token
                    id="unmapped"
                    rev={String(s.files)}
                    state={s.files === 0 ? 'stale' : 'idle'}
                    word={s.files === 0 ? 'skipped' : 'not mapped yet'}
                  >
                    load
                  </Token>
                ) : (
                  s.instances.map((t, i) => (
                    <Token
                      key={i}
                      id={`load-${i}`}
                      from={`file-${i}`}
                      rev={`${t.state} ${t.tries}`}
                      state={
                        t.state === 'failed' ? 'failed' : t.state === 'success' ? 'idle' : 'waiting'
                      }
                      word={t.state}
                    >
                      load [{i}]{t.tries > 1 && ', try 2'}
                    </Token>
                  ))
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<MapState, MapEvent>
            sim={sim}
            label="Do"
            actions={[
              { label: 'It finds 3 files', event: 'three' },
              { label: 'It finds no files', event: 'zero' },
              s.instances[1]?.state === 'failed' || s.instances[1]?.tries === 2
                ? { label: 'Retry load [1]', event: 'retry' }
                : { label: 'Run the instances', event: 'run' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const PAST = [
  { value: 'true', label: 'True' },
  { value: 'false', label: 'False' },
] as const

/** Step 4: late but right, or on time but wrong. */
export function AirflowPastDependency() {
  const [value, setValue] = useState<'true' | 'false'>('true')
  return (
    <VisualFrame id="airflow-past-dependency">
      {({ reducedMotion }) => (
        <>
          <Choice label="depends_on_past" options={PAST} value={value} onChange={setValue} />
          <Balance key={value} dependsOnPast={value === 'true'} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

function Balance({ dependsOnPast, still }: { dependsOnPast: boolean; still: boolean }) {
  const machine = useMemo(() => pastMachine(dependsOnPast), [dependsOnPast])
  const sim = useSim(machine)
  const { days } = sim.state
  return (
    <>
      <Scene still={still}>
        <Place name="Task compute_balance, day by day" kind="store" stack>
          {days.map((d, i) => {
            const wrong = d.balance !== null && d.balance !== RIGHT[i]
            const move = MOVES[i] ?? 0
            return (
              <Token
                key={i}
                id={`day-${i}`}
                rev={`${d.state} ${d.balance}`}
                state={
                  d.state === 'failed' || wrong
                    ? 'failed'
                    : d.state === 'waits'
                      ? 'waiting'
                      : 'idle'
                }
                word={
                  d.balance === null
                    ? d.state === 'waits'
                      ? 'waits for the day before'
                      : 'failed'
                    : `balance ${d.balance}${wrong ? `, not ${RIGHT[i]}` : ''}`
                }
              >
                {i + 1} Dec: {move > 0 ? '+' : '−'}
                {Math.abs(move)}
              </Token>
            )
          })}
        </Place>
      </Scene>
      <MiniSim<PastState, PastEvent>
        sim={sim}
        label="Do"
        actions={[
          { label: 'The next day comes', event: 'day' },
          { label: 'Repair 2 Dec and clear it', event: 'fix' },
        ]}
      />
    </>
  )
}
