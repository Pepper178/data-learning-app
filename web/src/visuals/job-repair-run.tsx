import { useState } from 'react'

import { SlotGrid, TaskGraph, Timeline, TimelineRow } from './airflow-parts'
import { Say } from './dbx-parts'
import { Choice, Readout } from './kit/controls'
import { Scene, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  PATTERNS,
  result,
  WAITS,
  type Cell,
  type Fails,
  type Pattern,
  type Wait,
} from './models/job-health-views'
import {
  detail,
  DEPS,
  MACHINE,
  repairSet,
  TASKS,
  type Broken,
  type RepairState,
  type Status,
  type TaskId,
} from './models/job-repair-run'
import { PredictOnce } from './predict-once'

const LOOK: Record<Status, PartState> = {
  'not run': 'idle',
  succeeded: 'new',
  failed: 'failed',
  'upstream failed': 'stale',
}

function Graph({ s }: { s: RepairState }) {
  const node = (id: TaskId) => ({
    id,
    state: LOOK[s.status[id]],
    word: s.status[id],
    detail: `${s.opened === id ? 'open · ' : ''}started ${s.starts[id]}×`,
  })
  const layers: TaskId[][] = [['load_orders', 'load_fx'], ['convert', 'fx_audit'], ['report']]
  return (
    <TaskGraph
      layers={layers.map((l) => l.map(node))}
      edges={TASKS.flatMap((t) => DEPS[t].map((d) => [d, t] as const))}
    />
  )
}

export default function JobRepairRun() {
  const sim = useSim(MACHINE, 2200)
  const { s } = sim.state
  return (
    <VisualFrame id="job-repair-run">
      {({ reducedMotion }) => (
        <>
          <Choice<Broken>
            label="The problem is in"
            options={(['load_fx', 'convert', 'report'] as const).map((value) => ({
              value,
              label: value,
            }))}
            value={s.broken}
            onChange={(broken) => sim.send({ type: 'set', broken })}
          />
          <SimColumns
            side={
              <>
                <div className="readouts">
                  <Readout
                    value={String(Object.values(s.starts).reduce((a, b) => a + b, 0))}
                    label="task starts in all"
                  />
                  <Readout value={String(repairSet(s).length)} label="tasks a repair would run" />
                </div>
                <p className="viz__note">Task names and errors are examples.</p>
              </>
            }
          >
            <Scene still={reducedMotion}>
              <Graph s={s} />
            </Scene>
            <p className="viz__note">
              {s.opened ? (
                <>
                  <strong>{s.opened}</strong>: {detail(s, s.opened)}
                </>
              ) : (
                'Open a task to read what happened to it.'
              )}
            </p>
            <Choice<TaskId | 'none'>
              label="Open a task"
              options={TASKS.map((value) => ({ value, label: value }))}
              value={s.opened ?? 'none'}
              onChange={(task) => task !== 'none' && sim.send({ type: 'open', task })}
            />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Act"
              actions={[
                { label: 'Fix the cause', event: { type: 'fix' } },
                { label: 'Repair run', event: { type: 'repair' } },
                { label: 'Run now', event: { type: 'now' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the run's result is read from its tasks. */
export function RunResultFromTasks() {
  const [fails, setFails] = useState<Fails>('fetch_fx')
  const run = result(fails)
  const node = (id: 'fetch_fx' | 'publish') => ({
    id,
    state: fails === id ? ('failed' as const) : ('new' as const),
    word: fails === id ? 'failed' : 'succeeded',
  })
  return (
    <VisualFrame id="run-result">
      {({ reducedMotion }) => (
        <>
          <Choice<Fails>
            label="What fails"
            options={(['nothing', 'fetch_fx', 'publish'] as const).map((value) => ({
              value,
              label: value,
            }))}
            value={fails}
            onChange={setFails}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <TaskGraph
                layers={[[node('fetch_fx')], [{ ...node('publish'), detail: 'Run if All done' }]]}
                edges={[['fetch_fx', 'publish']]}
              />
            </Scene>
          </div>
          <Say>
            Run result: <strong>{run}</strong>.{' '}
            {run === 'Succeeded with failures'
              ? 'A task failed, but the last task of the graph succeeded.'
              : run === 'Failed'
                ? 'The last task of the graph failed.'
                : 'Every task succeeded.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

const SPAN_LOOK = { waiting: 'waiting', failed: 'failed', work: 'active' } as const

/** Learn step 2: why a task started late. */
export function TaskWaitTime() {
  const [why, setWhy] = useState<Wait>('compute')
  const w = WAITS[why]
  return (
    <VisualFrame id="task-wait-time">
      {() => (
        <>
          <Choice<Wait>
            label="The task was late because of"
            options={(Object.keys(WAITS) as Wait[]).map((value) => ({
              value,
              label: WAITS[value].label,
            }))}
            value={why}
            onChange={setWhy}
          />
          <Timeline label="Minutes of the run" ticks={['0', '2', '4', '6']}>
            <TimelineRow
              columns={4}
              name="score"
              word="succeeded"
              spans={w.spans.map((s) => ({
                from: s.from / 2,
                to: s.to / 2,
                state: SPAN_LOOK[s.kind],
              }))}
            >
              works from minute 6 to 8
            </TimelineRow>
          </Timeline>
          <Say>{w.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

const CELLS: Record<Cell, { text: string; say: string; state: PartState }> = {
  ok: { text: 'ok', say: 'succeeded', state: 'idle' },
  fail: { text: 'FAIL', say: 'failed', state: 'failed' },
  up: { text: 'up', say: 'upstream failed', state: 'waiting' },
  skip: { text: 'skip', say: 'skipped', state: 'waiting' },
}

/** Learn step 3: the shape of the red in the matrix. */
export function JobHealthMatrix() {
  const [pattern, setPattern] = useState<Pattern>('task')
  const p = PATTERNS[pattern]
  return (
    <VisualFrame id="job-health-matrix">
      {() => (
        <>
          <Choice<Pattern>
            label="Trouble shows as"
            options={(Object.keys(PATTERNS) as Pattern[]).map((value) => ({
              value,
              label: PATTERNS[value].label,
            }))}
            value={pattern}
            onChange={setPattern}
          />
          <SlotGrid
            caption="Six runs, newest last"
            corner="task"
            columns={['1', '2', '3', '4', '5', '6']}
            rows={['extract', 'load', 'publish'].map((name, i) => ({
              name,
              cells: (p.rows[i] ?? []).map((c) => CELLS[c]),
            }))}
          />
          <Say>{p.note} (up: upstream failed.)</Say>
        </>
      )}
    </VisualFrame>
  )
}
