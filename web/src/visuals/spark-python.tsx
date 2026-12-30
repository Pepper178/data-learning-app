// The See simulations of the PySpark lessons.
import { useState, type ReactNode } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, type Tone } from './kit/controls'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim, type Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { Tables } from './model-parts'
import { row, table, type TableData } from './models/model-parts'
import type { Asked, PredictEvent } from './models/predict-once'
import {
  CHANGE_IDS,
  CHANGES,
  CONDITION_IDS,
  CONDITIONS,
  FILTER_ROWS,
  FILTERS,
  FLATTENS,
  FRAME_IDS,
  FRAMES,
  frameSum,
  inFrame,
  JOBS,
  jsonCode,
  JSONS,
  jsonTable,
  orderCount,
  revenue,
  SALES,
  say,
  STEPS,
  stepsCode,
  stepsTable,
  TESTS,
  testTables,
  TOOL_LABEL,
  TOOLBOX,
  TOOLS,
  TRUE_REVENUE,
  WINDOWS,
  type Change,
  type Condition,
  type Flatten,
  type FilterEvent,
  type FilterState,
  type Frame,
  type JsonEvent,
  type JsonState,
  type StepsEvent,
  type StepsState,
  type TestEvent,
  type TestState,
  type ToolEvent,
  type ToolState,
  type WindowEvent,
  type WindowState,
} from './models/spark-python'
import { PredictOnce } from './predict-once'

interface LayoutProps<S, E> {
  sim: Sim<S, E>
  tables: readonly TableData[]
  code: readonly string[]
  current?: number | readonly number[]
  stats?: readonly { value: string; label: string; tone?: Tone }[]
  children?: ReactNode
}

/** Tables and controls on the left, code and numbers on the right. */
function Layout<S, E>({ sim, tables, code, current, stats, children }: LayoutProps<S, E>) {
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="PySpark, shortened"
            lines={code}
            {...(current !== undefined && { current })}
          />
          {stats && (
            <div className="readouts">
              {stats.map((s) => (
                <Readout key={s.label} {...s} />
              ))}
            </div>
          )}
        </>
      }
    >
      <Tables list={tables} />
      <SimPlayer sim={sim} />
      {children}
    </SimColumns>
  )
}

export function SparkDataframeSteps() {
  const sim = useSim(STEPS)
  const s = sim.state
  return (
    <VisualFrame id="spark-dataframe-steps">
      {() => (
        <Layout
          sim={sim}
          tables={[stepsTable(s)]}
          code={stepsCode(s)}
          current={stepsCode(s).length - 1}
          stats={[
            { value: String(s.jobs), label: 'jobs that Spark has run' },
            {
              value: s.failed ? 'error' : s.shown ? 'done' : 'only planned',
              label: 'state of q',
              tone: s.failed ? 'bad' : s.shown ? 'good' : 'neutral',
            },
          ]}
        >
          <SimActions<StepsState, StepsEvent>
            sim={sim}
            label="Add to the query"
            actions={[
              { label: 'Keep paid orders', event: { type: 'filter' } },
              { label: 'Add the tax', event: { type: 'tax' } },
              { label: 'Drop amount', event: { type: 'drop' } },
            ]}
          />
          <SimActions<StepsState, StepsEvent>
            sim={sim}
            label="Ask for a result"
            actions={[{ label: 'Call show()', event: { type: 'show' } }]}
          />
        </Layout>
      )}
    </VisualFrame>
  )
}

function FilterRun({ condition }: { condition: Condition }) {
  const sim = useSim(FILTERS[condition])
  const { done } = sim.state.s
  const rows = FILTER_ROWS.map((r, i) => {
    const t = CONDITIONS[condition].test(r.status)
    const cells = [r.id, r.status ?? 'NULL', i < done ? say(t) : '?']
    if (i >= done) return row(cells)
    return t === true ? row(cells, 'active', 'stays') : row(cells, 'stale', 'dropped')
  })
  return (
    <Layout
      sim={sim}
      tables={[table('orders', ['order_id', 'status', 'answer'], rows)]}
      code={['status = F.col("status")', 'orders.filter(', `  ${CONDITIONS[condition].code})`]}
      current={2}
    >
      <PredictOnce sim={sim} />
      <SimActions<Asked<FilterState>, FilterEvent | PredictEvent>
        sim={sim}
        label="Do"
        actions={[{ label: 'Test the next row', event: { type: 'row' } }]}
      />
    </Layout>
  )
}

export function SparkNullFilter() {
  const [condition, setCondition] = useState<Condition>('ne')
  return (
    <VisualFrame id="spark-null-filter">
      {() => (
        <>
          <Choice
            label="Condition"
            options={CONDITION_IDS.map((c) => ({ value: c, label: CONDITIONS[c].code }))}
            value={condition}
            onChange={setCondition}
          />
          <FilterRun key={condition} condition={condition} />
        </>
      )}
    </VisualFrame>
  )
}

function WindowRun({ frame }: { frame: Frame }) {
  const sim = useSim(WINDOWS[frame])
  const { at } = sim.state
  const frameRows = at < 0 ? [] : inFrame(frame, at)
  const rows = SALES.map((s, i) => {
    const cells = [`March ${s.day}`, s.amount, i <= at ? frameSum(frame, i) : '?']
    if (i === at) return row(cells, 'new', 'current row')
    return frameRows.includes(i) ? row(cells, 'active', 'in the frame') : row(cells)
  })
  return (
    <Layout
      sim={sim}
      tables={[table('Shop north', ['day', 'amount', 'total'], rows)]}
      code={[
        'w = (Window.partitionBy("shop")',
        '  .orderBy("day")',
        ...FRAMES[frame].code,
        ')',
        'F.sum("amount").over(w)',
      ]}
      current={FRAMES[frame].code.map((_, i) => i + 2)}
      stats={[
        { value: at < 0 ? '–' : String(frameRows.length), label: 'rows in the frame' },
        { value: at < 0 ? '–' : String(frameSum(frame, at)), label: 'total of the current row' },
      ]}
    >
      <SimActions<WindowState, WindowEvent>
        sim={sim}
        label="Do"
        actions={[{ label: 'Go to the next row', event: { type: 'row' } }]}
      />
    </Layout>
  )
}

export function SparkWindowFrame() {
  const [frame, setFrame] = useState<Frame>('default')
  return (
    <VisualFrame id="spark-window-frame">
      {() => (
        <>
          <Choice
            label="Frame"
            options={FRAME_IDS.map((f) => ({ value: f, label: FRAMES[f].label }))}
            value={frame}
            onChange={setFrame}
          />
          <WindowRun key={frame} frame={frame} />
        </>
      )}
    </VisualFrame>
  )
}

function JsonRun({ how }: { how: Flatten }) {
  const sim = useSim(JSONS[how])
  const { stage } = sim.state
  const end = stage === 3
  return (
    <Layout
      sim={sim}
      tables={[jsonTable(how, stage)]}
      code={jsonCode(how)}
      {...(stage > 0 && { current: stage === 1 ? [0, 1, 2] : stage + 1 })}
      stats={[
        {
          value: end ? String(revenue(how)) : '?',
          label: `sum of total, right is ${TRUE_REVENUE}`,
          tone: !end ? 'neutral' : revenue(how) === TRUE_REVENUE ? 'good' : 'bad',
        },
        {
          value: end ? String(orderCount(how)) : '?',
          label: 'orders, right is 3',
          tone: !end ? 'neutral' : orderCount(how) === 3 ? 'good' : 'bad',
        },
      ]}
    >
      <SimActions<JsonState, JsonEvent>
        sim={sim}
        label="Do"
        actions={[{ label: 'Run the next step', event: { type: 'go' } }]}
      />
    </Layout>
  )
}

export function SparkJsonFlatten() {
  const [how, setHow] = useState<Flatten>('explode')
  return (
    <VisualFrame id="spark-json-flatten">
      {() => (
        <>
          <Choice
            label="Flatten with"
            options={FLATTENS.map((f) => ({ value: f, label: f }))}
            value={how}
            onChange={setHow}
          />
          <JsonRun key={how} how={how} />
        </>
      )}
    </VisualFrame>
  )
}

const TOOL_CODE: Record<(typeof TOOLS)[number], readonly string[]> = {
  builtin: ['df.withColumn("y", F.lower("x"))'],
  udf: ['@F.udf("string")', 'def f(value): ...', 'df.withColumn("y", f("x"))'],
  pandas: ['@F.pandas_udf("double")', 'def f(series): ...', 'df.withColumn("y", f("x"))'],
  map: [
    'def f(batches):',
    '    model = load()',
    '    for pdf in batches:',
    '        yield ...',
    'df.mapInPandas(f, schema)',
  ],
  apply: ['def f(pdf): ...', '(df.groupBy("shop")', '   .applyInPandas(f, schema))'],
}

export function SparkPythonTool() {
  const sim = useSim(TOOLBOX)
  const s = sim.state
  return (
    <VisualFrame id="spark-python-tool">
      {() => (
        <Layout
          sim={sim}
          tables={[
            table(
              'Jobs',
              ['Job', 'Your choice'],
              JOBS.map((j, i) => {
                if (i < s.job) return row([j.title, TOOL_LABEL[j.best]], 'active', 'solved')
                if (i > s.job) return row([j.title, ''])
                const choice = s.last ? TOOL_LABEL[s.last.tool] : '?'
                return s.last?.verdict === 'best'
                  ? row([j.title, choice], 'active', 'solved')
                  : s.last?.verdict === 'no'
                    ? row([j.title, choice], 'failed', 'wrong result')
                    : row([j.title, choice], undefined, s.last ? 'works, but costly' : 'now')
              }),
            ),
          ]}
          code={s.last ? TOOL_CODE[s.last.tool] : ['# choose a tool']}
          stats={[{ value: `${s.solved} of ${JOBS.length}`, label: 'jobs solved' }]}
        >
          <SimActions<ToolState, ToolEvent>
            sim={sim}
            label="Use"
            actions={TOOLS.map((tool) => ({
              label: TOOL_LABEL[tool],
              event: { type: 'use', tool } as const,
            }))}
          />
          <SimActions<ToolState, ToolEvent>
            sim={sim}
            label="Then"
            actions={[{ label: 'Next job', event: { type: 'next' } }]}
          />
        </Layout>
      )}
    </VisualFrame>
  )
}

function TestRun({ change }: { change: Change }) {
  const sim = useSim(TESTS[change])
  const { error } = CHANGES[change]
  const { ran } = sim.state.s
  return (
    <Layout
      sim={sim}
      tables={testTables(change)}
      code={[
        'assertDataFrameEqual(',
        `  result, expected${change === 'checked' ? ',' : ')'}`,
        ...(change === 'checked' ? ['  checkRowOrder=True)'] : []),
      ]}
      stats={[
        {
          value: !ran ? 'not run' : error ? 'failed' : 'passed',
          label: ran && error ? error : 'test',
          tone: !ran ? 'neutral' : error ? 'bad' : 'good',
        },
      ]}
    >
      <PredictOnce sim={sim} />
      <SimActions<Asked<TestState>, TestEvent | PredictEvent>
        sim={sim}
        label="Do"
        actions={[{ label: 'Run the test', event: { type: 'run' } }]}
      />
    </Layout>
  )
}

export function SparkDataframeTest() {
  const [change, setChange] = useState<Change>('order')
  return (
    <VisualFrame id="spark-dataframe-test">
      {() => (
        <>
          <Choice
            label="Difference in the result"
            options={CHANGE_IDS.map((c) => ({ value: c, label: CHANGES[c].label }))}
            value={change}
            onChange={setChange}
          />
          <TestRun key={change} change={change} />
        </>
      )}
    </VisualFrame>
  )
}
