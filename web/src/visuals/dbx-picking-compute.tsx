// The small views of the lesson "Picking compute for a workload".
import { useState } from 'react'

import { Say } from './dbx-parts'
import { UpBars } from './dbx-up-bars'
import { CheckList, Choice, Readout, Slider } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import {
  against,
  JOB_MIN,
  jobMinutes,
  minutes,
  MODES,
  NEEDS,
  PEOPLE,
  QUERIES,
  QUERY_MIN,
  TYPES,
  uptime,
  WAREHOUSE_START,
  type Mode,
  type Need,
  type Warehouse,
} from './models/dbx-compute-views'

/** Learn step 1: each need rules some compute types out. */
export function NarrowDown() {
  const [needs, setNeeds] = useState<ReadonlySet<Need>>(new Set<Need>(['Ends with the run']))
  const left = TYPES.filter((t) => against(t, needs) === undefined)
  return (
    <VisualFrame id="compute-narrow-down">
      {({ reducedMotion }) => (
        <>
          <CheckList label="The work needs" options={NEEDS} value={needs} onChange={setNeeds} />
          <Scene still={reducedMotion}>
            <Place name="Compute types" stack>
              {TYPES.map((t) => {
                const why = against(t, needs)
                return (
                  <Token
                    key={t.name}
                    id={t.name}
                    rev={why ?? 'fits'}
                    {...(why
                      ? { state: 'stale', word: `out: ${why}` }
                      : { state: 'active', word: 'fits' })}
                  >
                    {t.name}
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <Say>
            {left.length === 0
              ? 'No type meets all of this. Drop a need, or split the work in two.'
              : left.length === 1
                ? `Only one type is left: ${left[0]?.name}.`
                : `${left.length} types are left. Another need decides between them.`}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: how long machines are on for one run. */
export function BilledTime() {
  const [idle, setIdle] = useState(30)
  const rows = jobMinutes(idle)
  const longest = Math.max(...rows.map((r) => r.min))
  return (
    <VisualFrame id="job-billed-time">
      {() => (
        <>
          <Slider
            label="Idle timeout of the all-purpose cluster"
            min={10}
            max={90}
            step={10}
            value={idle}
            onChange={setIdle}
            format={(v) => `${v} min`}
          />
          <ul className="bars" aria-label={`Minutes on for a ${JOB_MIN}-minute job`}>
            {rows.map((r) => (
              <li key={r.name} className="bar-row" style={{ gridTemplateColumns: '14ch 1fr 7ch' }}>
                <span className="bar-row__name">{r.name}</span>
                <span className="bar-row__track" aria-hidden="true">
                  <span
                    className={`bar-row__fill${r.min > 2 * JOB_MIN ? ' is-hot' : ''}`}
                    style={{ width: `${(r.min / longest) * 100}%` }}
                  />
                </span>
                <span className="bar-row__value">{r.min} min</span>
              </li>
            ))}
          </ul>
          <Say>
            The report job works for {JOB_MIN} minutes on each. Classic machines also need about 5
            minutes to start, and the all-purpose cluster then waits {idle} minutes for a next
            command. Example times.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: auto stop, running time and starts on one morning. */
export function AutoStop() {
  const [type, setType] = useState<Warehouse>('pro')
  const [idle, setIdle] = useState(10)
  const periods = uptime(QUERIES, QUERY_MIN, idle)
  return (
    <VisualFrame id="warehouse-auto-stop">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Warehouse"
              options={[
                { value: 'pro', label: 'Pro' },
                { value: 'serverless', label: 'Serverless' },
              ]}
              value={type}
              onChange={setType}
            />
            <Slider
              label="Auto stop"
              min={5}
              max={60}
              step={5}
              value={idle}
              onChange={setIdle}
              format={(v) => `${v} min`}
            />
          </div>
          <p className="viz__note">
            Five dashboard queries, at 08:00, 08:12, 08:40, 09:35 and 11:00. Each takes {QUERY_MIN}{' '}
            minutes.
          </p>
          <UpBars label="When the warehouse is on" periods={periods} />
          <div className="readouts">
            <Readout value={`${minutes(periods)} min`} label="on this morning" />
            <Readout
              value={`${periods.length} of ${QUERIES.length}`}
              label="queries wait for a start"
            />
            <Readout value={WAREHOUSE_START[type]} label="for each start" />
          </div>
          <Say>
            {type === 'pro'
              ? 'On a pro warehouse a short auto stop saves minutes, but more people wait for a start.'
              : 'On serverless a start is hardly noticed, so a short auto stop costs nobody much time.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: who can use the cluster in each access mode. */
export function WhoCanAttach() {
  const [id, setId] = useState<Mode>('standard')
  const mode = MODES[id]
  return (
    <VisualFrame id="access-mode-who">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Access mode of team-dev"
            options={(Object.keys(MODES) as Mode[]).map((value) => ({
              value,
              label: MODES[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Cluster team-dev" kind="process">
                {PEOPLE.map(
                  (p, i) =>
                    mode.in[i] && (
                      <Token key={p} id={p} state="active" word="can run code">
                        {p}
                      </Token>
                    ),
                )}
              </Place>
              <Place name="Cannot use it" empty="nobody in this example">
                {PEOPLE.map(
                  (p, i) =>
                    !mode.in[i] && (
                      <Token key={p} id={p} state="failed" word="refused">
                        {p}
                      </Token>
                    ),
                )}
              </Place>
            </Scene>
          </div>
          <Say>{mode.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}
