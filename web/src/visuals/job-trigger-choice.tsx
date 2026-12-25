import { useState } from 'react'

import { Timeline, TimelineRow } from './airflow-parts'
import { Say } from './dbx-parts'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import { scheduleAt, WEEK, type Feed } from './models/job-trigger-choice'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOURS = ['00', '04', '08', '12', '16']
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`

function Week({ hours, run }: { hours: readonly number[]; run?: number }) {
  return (
    <Timeline
      label="When the data landed, by hour"
      ticks={HOURS}
      {...(run !== undefined && { now: run / 4, nowLabel: 'the scheduled time' })}
    >
      {hours.map((h, i) => (
        <TimelineRow
          key={DAYS[i]}
          columns={HOURS.length}
          name={DAYS[i]}
          word={run === undefined ? clock(h) : h <= run ? 'in time' : 'missed'}
          spans={[]}
          marks={[h / 4]}
        />
      ))}
    </Timeline>
  )
}

/** Learn step 1: the first question, when does the data arrive. */
export function ArrivalSpread() {
  const [feed, setFeed] = useState<Feed>('billing')
  const f = WEEK[feed]
  return (
    <VisualFrame id="arrival-spread">
      {() => (
        <>
          <Choice<Feed>
            label="Source"
            options={(Object.keys(WEEK) as Feed[]).map((value) => ({
              value,
              label: WEEK[value].label,
            }))}
            value={feed}
            onChange={setFeed}
          />
          <Week hours={f.hours} />
          <Say>{f.reading}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: what each guessed time costs. */
export function ScheduleGuess() {
  const [hour, setHour] = useState(5)
  const { missed, idle } = scheduleAt(hour)
  return (
    <VisualFrame id="schedule-guess">
      {() => (
        <>
          <Slider
            label="Schedule the run at"
            min={3}
            max={15}
            value={hour}
            onChange={setHour}
            format={clock}
          />
          <Week hours={WEEK.partner.hours} run={hour} />
          <div className="readouts">
            <Readout
              value={`${missed} of 7`}
              label="days run without the data"
              tone={missed > 0 ? 'bad' : 'good'}
            />
            <Readout value={`${idle.toFixed(1)} h`} label="data then sits, on average" />
          </div>
          <Say>
            {missed > 0
              ? 'Earlier is quicker on good days and wrong on late ones.'
              : 'Nothing is missed this week, but every early day now waits.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a data-driven job is silent on a day without data. */
export function NoDataGuard() {
  const [arrived, setArrived] = useState(false)
  const [guard, setGuard] = useState(false)
  return (
    <VisualFrame id="no-data-guard">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="The file arrives today" pressed={arrived} onChange={setArrived} />
            <Toggle label="Check for a run by 10:00" pressed={guard} onChange={setGuard} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Volume" kind="store" empty="no file today">
              {arrived && (
                <Token id="file" state="new" word="landed">
                  orders.csv
                </Token>
              )}
            </Place>
            <Place name="File arrival job" kind="process" empty="no run, no error">
              {arrived && (
                <Token id="run" from="file" state="new" word="succeeded">
                  run
                </Token>
              )}
            </Place>
            <Place name="On-call" empty="hears nothing">
              {guard && !arrived && (
                <Token id="alert" state="new" word="alert">
                  no run by 10:00
                </Token>
              )}
            </Place>
          </Scene>
          <Say>
            {arrived
              ? 'The run starts because the file landed.'
              : guard
                ? 'The job cannot report a run that never started. The separate check does.'
                : 'Nothing failed, because nothing ran. Nobody knows the file is missing.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
