import { useMemo, useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Inspector } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Predict } from './kit/Predict'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimPlayer } from './kit/SimControls'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  ANSWERS,
  BLOCKERS,
  catalystMachine,
  code,
  COUNTRIES,
  DAYS,
  domainOf,
  EMAILS,
  EXPLAIN,
  fate,
  FILES,
  FILTER_CODE,
  GROUPS,
  mayHold,
  PHASE_NAME,
  planNodes,
  prediction,
  scan,
  scanNode,
  udfMachine,
  type Blocker,
  type CatalystConfig,
  type CatalystEvent,
  type CatalystState,
  type Filter,
  type Layout,
  type Question,
  type UdfEvent,
  type UdfPlace,
} from './models/spark-catalyst-pushdown'

const FILTERS = (['partition', 'column', 'upper', 'udf'] as const).map((value) => ({
  value,
  label: FILTER_CODE[value],
}))
const LAYOUTS = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'sorted', label: 'Sorted by country' },
] as const

export default function SparkCatalystPushdown() {
  const [filter, setFilter] = useState<Filter>('column')
  const [layout, setLayout] = useState<Layout>('mixed')
  const config = useMemo(() => ({ filter, layout }), [filter, layout])
  return (
    <VisualFrame id="spark-catalyst-pushdown">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="Filter" options={FILTERS} value={filter} onChange={setFilter} />
            <Choice
              label="Rows in each file"
              options={LAYOUTS}
              value={layout}
              onChange={setLayout}
            />
          </div>
          <Catalyst key={`${filter} ${layout}`} config={config} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

type CatalystSim = Sim<CatalystState, CatalystEvent>

/** The plan tree on the driver: result on top, files at the bottom. */
function Plan({ sim, filter }: { sim: CatalystSim; filter: Filter }) {
  const { phase } = sim.state
  const old = new Map(
    (sim.before ? planNodes(filter, sim.before.phase) : []).map((n) => [n.id, n.text]),
  )
  return (
    <Place name="Driver" kind="process" stack word={PHASE_NAME[phase]}>
      {planNodes(filter, phase).map((n) => {
        const changed = sim.before !== null && old.get(n.id) !== n.text
        return (
          <Token
            key={n.id}
            id={n.id}
            rev={n.text}
            {...(changed && { state: 'new' as const, word: old.has(n.id) ? 'rewritten' : 'new' })}
          >
            {n.text}
          </Token>
        )
      })}
    </Place>
  )
}

function Catalyst({ config, still }: { config: CatalystConfig; still: boolean }) {
  const machine = useMemo(() => catalystMachine(config), [config])
  const sim = useSim(machine)
  const { phase, prediction: guess } = sim.state
  const node = scanNode(config.filter)
  const planned = phase === 'physical' || phase === 'scanned'
  const done = phase === 'scanned'
  const result = scan(config)
  const facts = (known: boolean) => [
    { name: 'PartitionFilters', value: known ? node.partitionFilters : 'not planned yet' },
    { name: 'PushedFilters', value: known ? node.pushedFilters : 'not planned yet' },
    { name: 'ReadSchema', value: known ? node.readSchema.join(', ') : 'not planned yet' },
  ]
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="Your code" lines={code(config.filter)} />
          <Inspector
            label="What the scan node asks for"
            facts={facts(planned)}
            before={sim.event?.type === 'go' && phase === 'physical' ? facts(false) : null}
          />
          <div className="readouts">
            <Readout
              value={done ? `${result.groups} of ${GROUPS}` : '–'}
              label="row groups read"
              tone={!done ? 'neutral' : result.groups < GROUPS ? 'good' : 'bad'}
            />
            <Readout
              value={done ? result.rowsRead.toLocaleString('en-US') : '–'}
              label="rows the scan returned"
            />
            <Readout value={done ? String(result.rowsOut) : '–'} label="rows in the result" />
          </div>
          <p className="viz__note">
            Example files: three days of orders, one file a day, three row groups of 200 rows. Plans
            are shortened.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Plan sim={sim} filter={config.filter} />
        <p className="viz__stage">Files · row groups with min and max of country</p>
        <div className="boxes">
          {DAYS.map((day) => {
            const closed = done && config.filter === 'partition' && day !== DAYS[0]
            return (
              <Place
                key={day}
                name={`order_date=${day}`}
                kind="store"
                stack
                {...(closed && { state: 'stale' as const, word: 'not opened' })}
              >
                {FILES[config.layout].map((g, i) => {
                  const f = fate(config, day, g)
                  return (
                    <Token
                      key={i}
                      id={`${day} ${i}`}
                      {...(done &&
                        !closed &&
                        (f === 'read'
                          ? { state: 'active' as const, word: 'read' }
                          : { state: 'stale' as const, word: 'skipped' }))}
                    >
                      {g.min} to {g.max}
                    </Token>
                  )
                })}
              </Place>
            )
          })}
        </div>
      </Scene>
      <SimPlayer sim={sim} />
      {planned && (
        <Predict
          {...prediction(config)}
          prediction={guess}
          onPredict={(value) => sim.send({ type: 'predict', value })}
          revealed={done}
        />
      )}
    </SimColumns>
  )
}

// Small views for the Learn steps.

const phasesMachine = {
  ...catalystMachine({ filter: 'column', layout: 'mixed' }, 'physical'),
  intro:
    'The tree as you wrote it: select, then filter, then select. A quote mark means Spark does not know yet if the column exists.',
}
const PHASE_BUTTON = {
  parsed: 'Analyze',
  analyzed: 'Optimize',
  optimized: 'Choose operators',
  physical: 'Choose operators',
  scanned: 'Choose operators',
} as const

/** Learn step 1: one tree, rewritten phase by phase. */
export function SparkPlanPhases() {
  const sim = useSim(phasesMachine)
  return (
    <VisualFrame id="spark-plan-phases">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Plan sim={sim} filter="column" />
          </Scene>
          <MiniSim
            sim={sim}
            label="Next phase"
            actions={[{ label: PHASE_BUTTON[sim.state.phase], event: { type: 'go' } }]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const QUESTIONS = [
  { value: 'read', label: 'What is read?' },
  { value: 'shuffles', label: 'How many stages?' },
  { value: 'fused', label: 'What is fused?' },
] as const

/** Learn step 2: where to look in the text explain() prints. */
export function SparkReadExplain() {
  const [question, setQuestion] = useState<Question>('read')
  const answer = ANSWERS[question]
  return (
    <VisualFrame id="spark-read-explain">
      {() => (
        <>
          <Choice
            label="Ask the plan"
            options={QUESTIONS}
            value={question}
            onChange={setQuestion}
          />
          <CodePanel
            label='explain("formatted"): the final plan of a count per country, shortened'
            lines={EXPLAIN}
            current={answer.lines}
          />
          <p className="stepper__caption" aria-live="polite">
            {answer.text}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const VALUES = COUNTRIES.map((value) => ({ value, label: value }))

/** Learn step 3: the same pushed filter on two files. */
export function SparkRowGroups() {
  const [country, setCountry] = useState<(typeof COUNTRIES)[number]>('VN')
  const read = (layout: Layout) => FILES[layout].filter((g) => mayHold(g, country)).length
  return (
    <VisualFrame id="spark-row-groups">
      {() => (
        <>
          <Choice label="country =" options={VALUES} value={country} onChange={setCountry} />
          <div className="scene">
            <div className="boxes">
              {(['mixed', 'sorted'] as const).map((layout) => (
                <Place
                  key={layout}
                  name={layout === 'mixed' ? 'File with mixed rows' : 'File sorted by country'}
                  kind="store"
                  stack
                >
                  {FILES[layout].map((g, i) => (
                    <Token
                      key={i}
                      id={`${layout} ${i}`}
                      {...(mayHold(g, country)
                        ? { state: 'active' as const, word: 'read' }
                        : { state: 'stale' as const, word: 'skipped' })}
                    >
                      row group {i}: min {g.min}, max {g.max}
                    </Token>
                  ))}
                </Place>
              ))}
            </div>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {country} lies between min and max in {read('mixed')} of 3 row groups of the mixed file,
            and in {read('sorted')} of 3 of the sorted one. Only the others can be skipped.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FORMS = (['plain', 'cast', 'upper', 'udf', 'cache'] as const).map((value) => ({
  value,
  label: BLOCKERS[value].label,
}))

/** Learn step 4: how a filter is written decides what reaches the files. */
export function SparkPushdownBlockers() {
  const [form, setForm] = useState<Blocker>('cast')
  const b = BLOCKERS[form]
  return (
    <VisualFrame id="spark-pushdown-blockers">
      {() => (
        <>
          <Choice label="The filter" options={FORMS} value={form} onChange={setForm} />
          <CodePanel label="Code" lines={b.code} />
          <div className="scene">
            <Place
              name="PushedFilters in the plan"
              stack
              {...(b.works
                ? { state: 'active' as const, word: 'can skip row groups' }
                : { state: 'waiting' as const, word: 'skips nothing' })}
            >
              <Token id="pushed">{b.pushed}</Token>
            </Place>
          </div>
          <p className="stepper__caption" aria-live="polite">
            {b.fix}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: rows leave the executor for a Python worker and come back. */
export function SparkPythonUdf() {
  const sim = useSim(udfMachine)
  const at = sim.state
  const inPython = at === 'sent' || at === 'tagged'
  const rows = EMAILS.map((email, i) => (
    <Token key={i} id={`row ${i}`}>
      {email}
      {(at === 'tagged' || at === 'back') && ` → ${domainOf(email)}`}
    </Token>
  ))
  return (
    <VisualFrame id="spark-python-udf">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place
                name="Executor (Java)"
                kind="process"
                empty="task waits for the answers"
                {...(inPython && { state: 'waiting' as const, word: 'waits' })}
              >
                {!inPython && rows}
              </Place>
              <Place
                name="Python worker"
                kind="process"
                empty="no rows"
                {...(inPython && {
                  state: 'active' as const,
                  word: at === 'sent' ? 'got a batch' : 'ran 4 calls',
                })}
              >
                {inPython && rows}
              </Place>
            </div>
          </Scene>
          <MiniSim<UdfPlace, UdfEvent>
            sim={sim}
            label="Get the domain of each email with a UDF"
            actions={[
              { label: 'Send the batch', event: 'send' },
              { label: 'Run the function', event: 'run' },
              { label: 'Send answers back', event: 'return' },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
