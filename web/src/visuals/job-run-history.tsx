import { useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
import { Rows, Say } from './dbx-parts'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  cause,
  CODE,
  DRILL,
  EVIDENCE,
  FIX,
  judge,
  median,
  RUNS,
  slowest,
  taskTimes,
  type DrillState,
  type Pattern,
} from './models/job-run-history'
import { PredictOnce } from './predict-once'

const PATTERNS = [
  { value: 'spike', label: 'One slow run' },
  { value: 'trend', label: 'Slowly slower' },
  { value: 'step', label: 'A sudden jump' },
] as const

function Drill({ s, still }: { s: DrillState; still: boolean }) {
  const slow = slowest(s.pattern)
  const e = EVIDENCE[s.pattern]
  return (
    <Scene still={still}>
      <Place name="Tasks of the latest run" stack empty="not opened">
        {s.level >= 1 &&
          taskTimes(s.pattern).map((t) => (
            <Token
              key={t.task}
              id={`task-${t.task}`}
              rev={t.latest}
              state={t.task === slow.task ? 'active' : 'idle'}
              word={t.task === slow.task ? 'slow' : 'usual'}
            >
              {t.task}: {t.latest} min, usually {t.usual}
            </Token>
          ))}
      </Place>
      <Place name={`Inside ${s.level >= 2 ? slow.task : 'the slow task'}`} stack empty="not opened">
        {s.level >= 2 && (
          <>
            <Token id="attempts" word="">
              attempts: {e.attempts}
            </Token>
            <Token id="rows" rev={e.rows} word="">
              input: {e.rows} M rows, usually {e.usualRows} M
            </Token>
            <Token id="deploy" rev={String(e.deployed)} word="">
              code deployed since: {e.deployed ? 'yes, at run 7' : 'no'}
            </Token>
          </>
        )}
      </Place>
      <Place name="Cause" empty="not known yet">
        {s.level === 3 && (
          <Token id="cause" from="rows" state="new" word="found">
            {cause(e)}
          </Token>
        )}
      </Place>
    </Scene>
  )
}

export default function JobRunHistory() {
  const sim = useSim(DRILL, 2200)
  const { pattern, level } = sim.state.s
  const runs = RUNS[pattern]
  const max = Math.max(...runs)
  const v = judge(pattern)

  return (
    <VisualFrame id="job-run-history">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice<Pattern>
              label="Run history"
              options={PATTERNS}
              value={pattern}
              onChange={(p) => sim.send({ type: 'set', pattern: p })}
            />
          </div>
          <ol className="bars" aria-label="Duration of the last 12 runs, oldest first">
            {runs.map((m, i) => (
              <li key={i} className="bar-row">
                <span className="bar-row__name">run {i + 1}</span>
                <span className="bar-row__track" aria-hidden="true">
                  <span
                    className={`bar-row__fill${i === runs.length - 1 ? ' is-hot' : ''}`}
                    style={{ width: `${((m / max) * 100).toFixed(1)}%` }}
                  />
                </span>
                <span className="bar-row__value">{m} min</span>
              </li>
            ))}
          </ol>
          <div className="readouts">
            <Readout value={`${v.baseline} min`} label="baseline: median of runs 1–11" />
            <Readout value={`${v.latest} min`} label="latest run" />
            <Readout value={`+${v.change}%`} label="against the baseline" tone="bad" />
            <Readout value={v.kind} label="pattern" />
          </div>
          <p className="viz__note">Inside the latest run, one level at a time:</p>
          <Drill s={sim.state.s} still={reducedMotion} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          {level === 3 && <p className="viz__note">{FIX[pattern]}</p>}
          <CodePanel label="Run times from a system table" lines={CODE} current={2} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: a run has one row per clock hour it touches in the system table. */
export function RunHourSlices() {
  const [minutes, setMinutes] = useState(150)
  const first = 20
  const end = first + minutes
  const slices = Array.from({ length: Math.ceil(end / 60) }, (_, i) => ({
    from: Math.max(first, i * 60),
    to: Math.min(end, (i + 1) * 60),
  }))
  const clock = (m: number) =>
    `${String(2 + Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  return (
    <VisualFrame id="run-hour-slices">
      {() => (
        <>
          <Slider
            label="The run starts at 02:20 and takes"
            min={20}
            max={200}
            step={10}
            value={minutes}
            onChange={setMinutes}
            format={(m) => `${m} min`}
          />
          <Rows
            head={['run_id', 'start', 'end']}
            rows={slices.map((s) => ['884', clock(s.from), clock(s.to)])}
          />
          <Say>
            {slices.length} row{slices.length === 1 ? '' : 's'} for one run, cut at each full hour.
            Last end minus first start gives {minutes} minutes
            {slices.length > 1 && '; one row alone would not'}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: one odd run moves the average, not the median. */
export function MedianOrAverage() {
  const [odd, setOdd] = useState(90)
  const runs = [30, 31, 29, 30, 32, 30, odd]
  const average = Math.round(runs.reduce((a, b) => a + b, 0) / runs.length)
  return (
    <VisualFrame id="median-or-average">
      {() => (
        <>
          <Slider
            label="The odd run takes"
            min={30}
            max={240}
            step={10}
            value={odd}
            onChange={setOdd}
            format={(m) => `${m} min`}
          />
          <p className="viz__note">Seven runs, in minutes: {runs.join(', ')}</p>
          <div className="readouts">
            <Readout value={`${median(runs)} min`} label="median" />
            <Readout value={`${average} min`} label="average" />
          </div>
          <Say>The median stays where the normal runs are. The average follows the odd one.</Say>
        </>
      )}
    </VisualFrame>
  )
}

const WHERE = {
  wait: {
    label: 'run A',
    rows: [
      ['extract', '3', '3', '0'],
      ['score', '8', '8', '11'],
    ],
    note: 'score worked as long as usual. It waited 11 minutes for compute to start.',
  },
  work: {
    label: 'run B',
    rows: [
      ['extract', '3', '14', '0'],
      ['score', '8', '8', '0'],
    ],
    note: 'extract itself took longer. Open its query profile or Spark UI next.',
  },
}

/** Learn step 3: compare task by task, working time apart from waiting. */
export function TaskAgainstNormal() {
  const [run, setRun] = useState<keyof typeof WHERE>('wait')
  return (
    <VisualFrame id="task-against-normal">
      {() => (
        <>
          <Choice
            label="Slow run"
            options={[
              { value: 'wait', label: WHERE.wait.label },
              { value: 'work', label: WHERE.work.label },
            ]}
            value={run}
            onChange={setRun}
          />
          <Timeline label="Minutes of this run" ticks={['0', '5', '10', '15', '20']}>
            {WHERE[run].rows.map(([task, , now, wait], i, all) => {
              const before = all.slice(0, i).reduce((n, r) => n + Number(r[2]) + Number(r[3]), 0)
              const start = before + Number(wait)
              return (
                <TimelineRow
                  key={task}
                  columns={5}
                  name={task}
                  spans={[
                    { from: before / 5, to: start / 5, state: 'waiting' },
                    { from: start / 5, to: (start + Number(now)) / 5, state: 'active' },
                  ]}
                />
              )
            })}
          </Timeline>
          <Rows head={['task', 'usual', 'now', 'waited']} rows={WHERE[run].rows} />
          <Say>{WHERE[run].note}</Say>
        </>
      )}
    </VisualFrame>
  )
}
