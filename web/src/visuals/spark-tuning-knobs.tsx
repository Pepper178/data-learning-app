import { Rows } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  broadcasts,
  code,
  MACHINE,
  stages,
  TARGET_MB,
  type Partitions,
  type Stage,
  type Threshold,
  type TuneState,
} from './models/spark-tuning-knobs'
import { PredictOnce } from './predict-once'

const THRESHOLDS: readonly { value: Threshold; label: string }[] = [
  { value: '-1', label: '-1 (off)' },
  { value: '10MB', label: '10 MB (default)' },
  { value: '100MB', label: '100 MB' },
]

const size = (mb: number) =>
  mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`

function StageTokens({ st }: { st: Stage }) {
  const id = st.name
  const merged = st.tasks < st.written
  return (
    <>
      <Token id={`${id}-written`}>
        shuffle writes {st.written} partitions × {size(st.size)}
      </Token>
      {st.hot !== null && (
        <Token
          id={`${id}-hot`}
          {...(st.split > 0
            ? { state: 'new', word: `split into ${st.split} tasks` }
            : st.hot > 1024
              ? { state: 'failed', word: 'one huge task' }
              : {})}
        >
          hot partition: {size(st.hot)}
        </Token>
      )}
      <Token
        id={`${id}-tasks`}
        from={`${id}-written`}
        rev={st.tasks}
        {...(merged && { state: 'new', word: `AQE merged to about ${TARGET_MB} MB` })}
      >
        runs {st.tasks} tasks, largest {size(st.largest)}
      </Token>
    </>
  )
}

function TuneScene({ s, still }: { s: TuneState; still: boolean }) {
  const all = stages(s.settings, s.skew)
  return (
    <Scene still={still}>
      <Place name="Join: orders 40 GB, customers 60 MB" stack>
        {broadcasts(s.settings.threshold) ? (
          <Token id="broadcast" state="new" word="no join shuffle">
            customers copied to every executor
          </Token>
        ) : (
          <StageTokens st={all[0] as Stage} />
        )}
      </Place>
      <Place name="Group by: 4 GB to shuffle" stack>
        <StageTokens st={all.at(-1) as Stage} />
      </Place>
    </Scene>
  )
}

export default function SparkTuningKnobs() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const last = s.runs.at(-1)
  const set = (settings: Partial<TuneState['settings']>) => sim.send({ type: 'set', settings })
  return (
    <VisualFrame id="spark-tuning-knobs">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="autoBroadcastJoinThreshold"
              options={THRESHOLDS}
              value={s.settings.threshold}
              onChange={(threshold) => set({ threshold })}
            />
            <Choice
              label="shuffle.partitions"
              options={[
                { value: '8', label: '8' },
                { value: '200', label: '200 (default)' },
                { value: '8000', label: '8000' },
              ]}
              value={String(s.settings.partitions)}
              onChange={(p) => set({ partitions: Number(p) as Partitions })}
            />
            <Toggle
              label="Adaptive Query Execution"
              pressed={s.settings.aqe}
              onChange={(aqe) => set({ aqe })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="Settings, then the query" lines={code(s.settings)} />
                <div className="readouts">
                  <Readout value={last ? last.join : 'not run'} label="join of the last run" />
                  <Readout
                    value={last ? `${last.largestMb} MB` : '…'}
                    label="largest task of the last run"
                    tone={last?.verdict === 'spills to disk' ? 'bad' : 'neutral'}
                  />
                </div>
                <p className="viz__note">
                  Sizes are examples. The picture shows the settings chosen now; the table shows
                  what has run.
                </p>
              </>
            }
          >
            <TuneScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Measure"
              actions={[{ label: 'Run the job', event: { type: 'run' } }]}
            />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[{ label: 'One customer gets huge', event: { type: 'skew' } }]}
            />
            {s.runs.length > 0 && (
              <Rows
                head={['Run', 'Changed', 'Shuffled', 'Largest', 'Result']}
                rows={s.runs.map((r, i) => [
                  String(i + 1),
                  r.changed.join(', ') || '—',
                  `${r.shuffledGb} GB`,
                  `${r.largestMb} MB`,
                  r.verdict,
                ])}
              />
            )}
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}
