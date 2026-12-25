import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  active,
  clock,
  cronjob,
  DEADLINE_MIN,
  endOf,
  FROM,
  manifest,
  mostAtOnce,
  SCHEDULES,
  slot,
  TO,
  type Policy,
  type Setup,
  type State,
} from './models/k8s-cronjob-concurrency'
import {
  COMPLETIONS,
  delay,
  HISTORY,
  INDEXED,
  KEEP,
  LATE_MIN,
  lateStart,
  RETRY,
  type HistoryEvent,
  type HistoryState,
  type IndexEvent,
  type IndexState,
  type RetryEvent,
  type RetryState,
} from './models/k8s-job-views'
import { PredictOnce } from './predict-once'

/** After many outages the night can last a few minutes longer than the axis. */
const onAxis = (min: number) => Math.min(min, TO)
const percent = (min: number) => `${((onAxis(min) - FROM) / (TO - FROM)) * 100}%`

/** One line of the time axis: the schedule, what became of it, and its run as a bar. */
function Row({ s, schedule }: { s: State; schedule: number }) {
  const run = s.runs.find((r) => r.schedule === schedule)
  const what = slot(s, schedule)
  const end = run && Math.min(s.now, endOf(run))
  const status = !run
    ? what
    : run.stopped !== null
      ? `✕ stopped at ${clock(run.stopped)}, unfinished`
      : run.done <= s.now
        ? `done at ${clock(run.done)}`
        : '▶ active'
  const late = run && run.start > schedule ? `started late at ${clock(run.start)}, ` : ''
  const look = !run
    ? ` is-${what === 'ahead' ? 'ahead' : 'missed'}`
    : run.stopped !== null
      ? ' is-stopped'
      : ''
  return (
    <li className={`k8s-tl__row${look}`}>
      <span className="k8s-tl__text">
        <strong>{clock(schedule)} run</strong> <span>{late + status}</span>
      </span>
      <span className="k8s-tl__track" aria-hidden="true">
        <span className="k8s-tl__due" style={{ left: percent(schedule) }} />
        {run && end !== undefined && (
          <span
            className="k8s-tl__bar"
            style={{
              left: percent(run.start),
              width: `${((onAxis(end) - run.start) / (TO - FROM)) * 100}%`,
            }}
          />
        )}
        {s.now >= FROM && <span className="k8s-tl__now" style={{ left: percent(s.now) }} />}
      </span>
    </li>
  )
}

function Timeline({ s }: { s: State }) {
  return (
    <div className="k8s-tl">
      <p className="viz__stage">
        Now {clock(s.now)} · CronJob controller {s.down ? '✕ down' : 'running'}
      </p>
      <ol className="k8s-tl__rows" aria-label="Runs by schedule">
        {SCHEDULES.map((t) => (
          <Row key={t} s={s} schedule={t} />
        ))}
      </ol>
      <p className="k8s-tl__axis" aria-hidden="true">
        {SCHEDULES.map((t) => (
          <span key={t}>{clock(t)}</span>
        ))}
      </p>
    </div>
  )
}

function Night({ setup }: { setup: Setup }) {
  const [machine] = useState(() => cronjob(setup))
  const sim = useSim(machine)
  const { s } = sim.state
  const most = mostAtOnce(s)
  const never = SCHEDULES.filter((t) => slot(s, t) === 'never started').length
  return (
    <SimColumns
      side={
        <>
          <CodePanel label="The CronJob, shortened" lines={manifest(setup)} current={3} />
          <div className="readouts">
            <Readout value={String(active(s).length)} label="runs active now" />
            <Readout
              value={String(most)}
              label="most runs at once"
              tone={most > 1 ? 'bad' : 'good'}
            />
            <Readout value={String(never)} label="runs that never start" />
          </div>
          <p className="viz__note">
            Example times. The thin line marks when a run was due; the other line is now.
          </p>
        </>
      }
    >
      <Timeline s={s} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          s.down
            ? {
                label: 'Controller is back in 15 minutes',
                event: { type: 'controller', on: true } as const,
              }
            : {
                label: 'Stop the CronJob controller',
                event: { type: 'controller', on: false } as const,
              },
        ]}
      />
    </SimColumns>
  )
}

const POLICIES: readonly { value: Policy; label: string }[] = [
  { value: 'Allow', label: 'Allow' },
  { value: 'Forbid', label: 'Forbid' },
  { value: 'Replace', label: 'Replace' },
]

export default function K8sCronjobConcurrency() {
  const [setup, setSetup] = useState<Setup>({ policy: 'Allow', slow: 160, deadline: false })
  return (
    <VisualFrame id="k8s-cronjob-concurrency">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="concurrencyPolicy"
              options={POLICIES}
              value={setup.policy}
              onChange={(policy) => setSetup({ ...setup, policy })}
            />
            <Slider
              label="The 01:00 run takes"
              min={20}
              max={220}
              step={20}
              value={setup.slow}
              onChange={(slow) => setSetup({ ...setup, slow })}
              format={(v) => `${v} min`}
            />
            <Toggle
              label={`Start at most ${DEADLINE_MIN} min late`}
              pressed={setup.deadline}
              onChange={(deadline) => setSetup({ ...setup, deadline })}
            />
          </div>
          <Night key={JSON.stringify(setup)} setup={setup} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: every try is a pod, and the limit counts failures. */
export function K8sJobRetries() {
  const sim = useSim(RETRY)
  const { failed, result } = sim.state
  return (
    <VisualFrame id="k8s-job-retries">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place
              name="Pods of Job load-rates"
              stack
              {...(result === 'Failed'
                ? { state: 'failed', word: 'Job Failed' }
                : result === 'Complete'
                  ? { word: 'Job Complete' }
                  : { word: 'Job active' })}
            >
              {Array.from({ length: failed }, (_, i) => (
                <Token key={i} id={`pod-${i}`} state="failed" word="Error">
                  pod {i + 1}
                  {i > 0 && `, after a wait of ${delay(i)} s`}
                </Token>
              ))}
              {result !== 'Failed' && (
                <Token
                  id={`pod-${failed}`}
                  rev={result}
                  {...(result === 'Complete'
                    ? { word: 'Completed' }
                    : { state: 'active', word: 'Running' })}
                >
                  pod {failed + 1}
                  {failed > 0 && `, after a wait of ${delay(failed)} s`}
                </Token>
              )}
            </Place>
          </Scene>
          <MiniSim<RetryState, RetryEvent>
            sim={sim}
            label="The running pod"
            actions={[
              { label: 'Fails', event: { type: 'fail' } },
              { label: 'Succeeds', event: { type: 'succeed' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a retried pod gets the same index. */
export function K8sIndexedJob() {
  const sim = useSim(INDEXED)
  const { slices } = sim.state
  const done = slices.filter((x) => x.done).length
  return (
    <VisualFrame id="k8s-indexed-job">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Indexes of Job load-regions" word={`${done} of ${COMPLETIONS} done`}>
              {slices.map((x, i) => (
                <Token
                  key={i}
                  id={`index-${i}`}
                  rev={`${x.tries} ${x.done}`}
                  {...(x.done
                    ? { word: 'done' }
                    : x.tries > 0
                      ? { state: 'active', word: x.tries > 1 ? `pod ${x.tries} runs` : 'runs' }
                      : { state: 'waiting', word: 'waits' })}
                >
                  index <strong>{i}</strong>
                </Token>
              ))}
            </Place>
          </Scene>
          <MiniSim<IndexState, IndexEvent>
            sim={sim}
            label="The lowest running index"
            actions={[
              { label: 'Finishes', event: { type: 'finish' } },
              { label: 'Crashes', event: { type: 'crash' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a missed run starts late, or not at all. */
export function K8sStartingDeadline() {
  const [late, setLate] = useState(20)
  const r = lateStart(late)
  return (
    <VisualFrame id="k8s-starting-deadline">
      {({ reducedMotion }) => (
        <>
          <CodePanel
            label="CronJob daily-report"
            lines={[
              'schedule: "0 2 * * *"',
              'timeZone: Asia/Ho_Chi_Minh',
              `startingDeadlineSeconds: ${LATE_MIN * 60}`,
            ]}
            current={2}
          />
          <Slider
            label="The controller was down and is back"
            min={0}
            max={60}
            step={5}
            value={late}
            onChange={setLate}
            format={(v) => `${v} min late`}
          />
          <Scene still={reducedMotion}>
            <Token id="due">Due at 02:00 in Ho Chi Minh City, which is 19:00 UTC</Token>
            <Token
              id="run"
              rev={String(r.starts)}
              {...(r.starts
                ? { state: 'active', word: 'the run starts' }
                : { state: 'failed', word: 'missed, never starts' })}
            >
              Controller looks at {r.local}, {r.utc} UTC
            </Token>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {r.starts
              ? `${late} minutes late is within the ${LATE_MIN} minutes that are allowed.`
              : `${late} minutes late is more than ${LATE_MIN}. The run is skipped, and the next one is due tomorrow at 02:00.`}{' '}
            Without startingDeadlineSeconds it would start even hours late.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a CronJob tidies up after itself, by count. */
export function K8sJobHistory() {
  const sim = useSim(HISTORY)
  const { jobs, day } = sim.state
  return (
    <VisualFrame id="k8s-job-history">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <div className="boxes boxes--3">
              {([true, false] as const).map((ok) => (
                <Place
                  key={String(ok)}
                  name={ok ? 'Succeeded Jobs' : 'Failed Jobs'}
                  stack
                  empty="none kept"
                  word={`keeps ${ok ? KEEP.ok : KEEP.failed}`}
                >
                  {jobs
                    .filter((j) => j.ok === ok)
                    .map((j) => (
                      <Token
                        key={j.day}
                        id={`job-${j.day}`}
                        {...(j.day === day && sim.event && { state: 'new' as const })}
                      >
                        night {j.day}, with pod and log
                      </Token>
                    ))}
                </Place>
              ))}
            </div>
          </Scene>
          <MiniSim<HistoryState, HistoryEvent>
            sim={sim}
            label="The next night"
            actions={[
              { label: 'Succeeds', event: { type: 'ok' } },
              { label: 'Fails', event: { type: 'failed' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
