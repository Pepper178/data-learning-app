// The small views of the lesson "Compute types and what each costs".
import { useState } from 'react'

import { Say } from './dbx-parts'
import { UpBars } from './dbx-up-bars'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import {
  COMMAND_MIN,
  COMMANDS,
  jobClusters,
  LINES,
  MACHINES,
  minutes,
  PER_CLUSTER,
  spread,
  uptime,
  type Line,
} from './models/dbx-compute-views'

/** Learn step 1: the same line on two kinds of compute. */
export function WhatRuns() {
  const [id, setId] = useState<Line>('count')
  const line = LINES[id]
  return (
    <VisualFrame id="serverless-what-runs">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Code"
            options={(Object.keys(LINES) as Line[]).map((value) => ({
              value,
              label: LINES[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <CodePanel label="Notebook cell" lines={line.code} />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Classic cluster" kind="process">
                <Token id="classic" rev={id} state="active" word="works">
                  {line.label}
                </Token>
              </Place>
              <Place name="Serverless notebook" kind="process">
                <Token
                  id="serverless"
                  rev={id}
                  {...(line.serverless
                    ? { state: 'active', word: 'works' }
                    : { state: 'failed', word: 'error' })}
                >
                  {line.label}
                </Token>
              </Place>
            </Scene>
          </div>
          <Say>{line.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: how long the cluster is on for four commands. */
export function IdleTimeout() {
  const [idle, setIdle] = useState(60)
  const periods = uptime(COMMANDS, COMMAND_MIN, idle)
  const work = COMMANDS.length * COMMAND_MIN
  return (
    <VisualFrame id="compute-idle-timeout">
      {() => (
        <>
          <Slider
            label="autotermination_minutes"
            min={10}
            max={120}
            step={10}
            value={idle}
            onChange={setIdle}
          />
          <p className="viz__note">
            Four commands today, at 09:00, 09:25, 10:30 and 14:00. Each takes {COMMAND_MIN} minutes.
          </p>
          <UpBars label="When the cluster is on" periods={periods} />
          <div className="readouts">
            <Readout value={`${work} min`} label="of work" />
            <Readout value={`${minutes(periods) - work} min`} label="on, but idle" />
            <Readout value={String(periods.length)} label="starts to wait for" />
          </div>
          <Say>
            A shorter timeout saves idle minutes, and a longer one saves starts. Example day.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: one cluster for each task, or one for the run. */
export function JobClusters() {
  const [mode, setMode] = useState<'own' | 'shared'>('own')
  const { clusters, end } = jobClusters(mode === 'shared')
  return (
    <VisualFrame id="job-cluster-shared">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Tasks load and export use"
            options={[
              { value: 'own', label: 'a cluster each' },
              { value: 'shared', label: 'one shared job cluster' },
            ]}
            value={mode}
            onChange={setMode}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              {clusters.map((slots, i) => (
                <Place
                  key={`${mode}-${i}`}
                  name={mode === 'shared' ? 'Shared cluster' : `Cluster ${i + 1}`}
                  kind="process"
                  stack
                >
                  {slots.map((slot, j) => (
                    <Token
                      key={j}
                      id={`${mode}-${i}-${j}`}
                      state={
                        slot.kind === 'work'
                          ? 'active'
                          : slot.kind === 'start'
                            ? 'waiting'
                            : 'stale'
                      }
                      word={slot.kind === 'work' ? 'works' : slot.kind === 'start' ? 'wait' : 'on'}
                    >
                      min {slot.from} to {slot.to}: {slot.what}
                    </Token>
                  ))}
                  <span className="box__empty">stops at minute {slots.at(-1)?.to}</span>
                </Place>
              ))}
            </Scene>
          </div>
          <Say>
            {mode === 'own'
              ? `The run ends at minute ${end}. Two clusters had to start, but none of them waits for the refresh task on the SQL warehouse.`
              : `The run ends at minute ${end}. The cluster starts once, and stays on while the refresh task runs on the SQL warehouse.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: queries at the same moment, clusters and the queue. */
export function WarehouseClusters() {
  const [queries, setQueries] = useState(25)
  const [max, setMax] = useState<'1' | '2' | '4'>('2')
  const { clusters, queued } = spread(queries, Number(max))
  return (
    <VisualFrame id="warehouse-clusters">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Queries at the same moment"
              min={5}
              max={50}
              step={5}
              value={queries}
              onChange={setQueries}
            />
            <Choice
              label="Most clusters"
              options={[
                { value: '1', label: '1' },
                { value: '2', label: '2' },
                { value: '4', label: '4' },
              ]}
              value={max}
              onChange={setMax}
            />
          </div>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Pro SQL warehouse" kind="process" stack>
                {clusters.map((n, i) => (
                  <Token key={i} id={`c${i}`} rev={n} state="active" word="running">
                    cluster {i + 1}: {n} queries
                  </Token>
                ))}
              </Place>
              <Place name="Queue" empty="nobody waits">
                {queued > 0 && (
                  <Token id="queue" rev={queued} state="waiting" word="wait">
                    {queued} queries
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <Say>
            {queued > 0
              ? 'The other queries wait in the queue until a cluster has room. They do not fail.'
              : `${clusters.length === 1 ? 'One cluster is' : `${clusters.length} clusters are`} enough.`}{' '}
            This view uses the advice for pro and classic warehouses: one cluster for every{' '}
            {PER_CLUSTER} queries.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: one run, one or two bills. */
export function TwoBills() {
  const [kind, setKind] = useState<'classic' | 'serverless'>('classic')
  const [hours, setHours] = useState(2)
  const classic = kind === 'classic'
  return (
    <VisualFrame id="compute-two-bills">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="The job runs on"
              options={[
                { value: 'classic', label: 'Classic jobs compute' },
                { value: 'serverless', label: 'Serverless' },
              ]}
              value={kind}
              onChange={setKind}
            />
            <Slider label="Hours" min={1} max={8} value={hours} onChange={setHours} />
          </div>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Bill from Databricks">
                <Token id="dbu" rev={`${kind}${hours}`} state="active" word="DBUs">
                  {classic
                    ? `${MACHINES * hours} DBUs at the jobs rate`
                    : 'the DBUs used, at the serverless rate'}
                </Token>
              </Place>
              <Place name="Bill from your cloud provider" empty="no machines for this job">
                {classic && (
                  <Token id="vm" rev={hours} state="active" word="machines">
                    {MACHINES * hours} machine hours
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <Say>
            {classic
              ? `${MACHINES} machines for ${hours} h are on two bills. The example uses 1 DBU per machine and hour.`
              : 'The machines are in the Databricks account, so there is one bill for the compute. How many DBUs it was is in system.billing.usage.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
