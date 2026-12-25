import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  currentSnapshot,
  filesBy,
  MACHINE,
  storageMb,
  type LakeState,
  type Use,
} from './models/lakehouse-maintenance'
import {
  BRONZE,
  SILVER,
  COMMIT_SECONDS,
  commitLoad,
  LAYER_WALK,
  LAYERS,
  MEDALLION,
  ORDERS_PER_SECOND,
  RIGHT,
  SYMPTOMS,
  type Batch,
  type LayerEvent,
  type LayerState,
  type MedallionEvent,
  type MedallionState,
  type Symptom,
} from './models/lakehouse-views'
import { PredictOnce } from './predict-once'

const USES: readonly { use: Use; name: string; empty: string; state: PartState }[] = [
  { use: 'current', name: 'Files the current snapshot lists', empty: 'none', state: 'idle' },
  { use: 'old', name: 'Files only older snapshots list', empty: 'none', state: 'stale' },
  { use: 'orphan', name: 'Files no snapshot lists', empty: 'none', state: 'stale' },
]

const QUERY = {
  running: { state: 'active', word: 'running' },
  done: { state: 'idle', word: 'finished' },
  failed: { state: 'failed', word: 'file not found' },
} as const

function LakeScene({
  s,
  before,
  still,
}: {
  s: LakeState
  before: LakeState | null
  still: boolean
}) {
  const { id, manifests } = currentSnapshot(s)
  const known = new Set(before?.snapshots.flatMap((x) => x.manifests.map((m) => m.name)))
  return (
    <Scene still={still}>
      <div className="boxes">
        <Place name="Snapshots" kind="store" word={`day ${s.day}`}>
          <Token id="snapshots" rev={`${s.snapshots[0]?.id}-${id}`}>
            {s.snapshots.length === 1 ? `only ${id}` : `${s.snapshots[0]?.id} to ${id}`}
          </Token>
        </Place>
        <Place name="Long query" kind="process" empty="not started">
          {s.query && (
            <Token id="query" {...QUERY[s.query.state]}>
              on snapshot {s.query.snapshot}
            </Token>
          )}
        </Place>
      </div>
      <Place name="Manifests of the current snapshot" kind="store">
        {manifests.map((m) => (
          <Token
            key={m.name}
            id={m.name}
            {...(before && !known.has(m.name) && { state: 'new', word: '' })}
          >
            {m.name}: {m.files.length} file{m.files.length === 1 ? '' : 's'}
          </Token>
        ))}
      </Place>
      {USES.map(({ use, name, empty, state }) => (
        <Place key={use} name={name} kind="store" empty={empty}>
          {filesBy(s, use).map((f) => (
            <Token
              key={f.name}
              id={f.name}
              {...(before && !before.storage.some((b) => b.name === f.name)
                ? { state: 'new', word: '' }
                : { state, word: '' })}
            >
              {f.name}, {f.mb} MB
            </Token>
          ))}
        </Place>
      ))}
    </Scene>
  )
}

export default function LakehouseMaintenance() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const { lines, current } = code(sim.event)
  return (
    <VisualFrame id="lakehouse-maintenance">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel label="The nightly jobs (shortened)" lines={lines} current={current} />
              <div className="readouts">
                <Readout
                  value={String(filesBy(s, 'current').length)}
                  label="data files a query opens"
                />
                <Readout
                  value={String(currentSnapshot(s).manifests.length)}
                  label="manifests to plan with"
                />
                <Readout value={`${storageMb(s)} MB`} label="in object storage" />
                <Readout value={String(s.snapshots.length)} label="snapshots kept" />
              </div>
              <p className="viz__note">
                Drawn small: 3 commits a day instead of 1,440. Expiry keeps 1 day here; the default
                is 5 days. By default, rewrite_data_files skips a group with fewer than 5 small
                files (min-input-files). The groups here are smaller only to fit the picture.
              </p>
            </>
          }
        >
          <LakeScene s={s} before={sim.before?.s ?? null} still={reducedMotion} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Let time pass"
            actions={[
              { label: 'Stream for a day', event: { type: 'stream' } },
              s.query?.state === 'running'
                ? { label: 'Finish the long query', event: { type: 'finish-query' } }
                : { label: 'Start a long query', event: { type: 'start-query' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Run a job"
            actions={[
              { label: 'Compact', event: { type: 'compact' } },
              { label: 'Expire, older than 1 day', event: { type: 'expire' } },
              { label: 'Remove orphans', event: { type: 'orphans' } },
              { label: 'Rewrite manifests', event: { type: 'manifests' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it"
            actions={[{ label: 'Expire all but the latest', event: { type: 'expire-all' } }]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: engines are swapped at the top, the layers below stay. */
export function LakeLayers() {
  const sim = useSim(LAYER_WALK)
  const { engine, depth } = sim.state
  return (
    <VisualFrame id="lakehouse-layers">
      {({ reducedMotion }) => (
        <>
          <Scene still={reducedMotion}>
            <Place name="Engine" kind="process" word={depth === 3 ? 'has the result' : 'running'}>
              <Token id="engine" rev={engine}>
                {engine}
              </Token>
            </Place>
            {LAYERS.map(({ name, holds }, i) => (
              <Place
                key={name}
                name={name}
                kind="store"
                {...(depth === i + 1
                  ? { state: 'active' as const, word: 'answers' }
                  : depth > i && { word: 'done' })}
              >
                <Token id={name}>{holds}</Token>
              </Place>
            ))}
          </Scene>
          <MiniSim<LayerState, LayerEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Ask the next layer', event: { type: 'next' } },
              {
                label: engine === 'Trino' ? 'Swap Trino for DuckDB' : 'Swap DuckDB for Trino',
                event: { type: 'swap' },
              },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a bug in the gold job is repaired from silver; the layers below stay. */
export function MedallionRebuild() {
  const sim = useSim(MEDALLION)
  const { fixed, silverRuns, goldRuns, gold } = sim.state
  return (
    <VisualFrame id="lakehouse-medallion-rebuild">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Bronze: raw events" kind="store" stack>
                {BRONZE.map((e) => (
                  <Token key={e.at} id={e.at}>
                    {e.at} payment {e.id}: {e.status}, {e.amount}
                  </Token>
                ))}
              </Place>
              <Place name="Silver: one row per payment" kind="store" stack>
                {SILVER.map((p) => (
                  <Token key={p.id} id={`silver-${p.id}`} rev={silverRuns}>
                    payment {p.id}: {p.status}, {p.amount}
                  </Token>
                ))}
              </Place>
              <Place name="Gold: revenue" kind="store" stack>
                <Token
                  id="gold"
                  rev={goldRuns}
                  from="silver-1"
                  {...(gold === RIGHT
                    ? { state: 'new', word: 'right' }
                    : { state: 'failed', word: 'wrong' })}
                >
                  {gold}
                </Token>
              </Place>
            </Scene>
          </div>
          <p className="viz__note">
            The gold job adds up <strong>{fixed ? 'only paid' : 'all'}</strong> payments.
          </p>
          <MiniSim<MedallionState, MedallionEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Fix the gold job', event: { type: 'fix' } },
              { label: 'Rebuild silver', event: { type: 'silver' } },
              { label: 'Rebuild gold', event: { type: 'gold' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

const SYMPTOM_OPTIONS = (Object.keys(SYMPTOMS) as Symptom[]).map((value) => ({
  value,
  label: SYMPTOMS[value].label,
}))

/** Learn step 3: which number asks for which job. */
export function TableHealth() {
  const [id, setId] = useState<Symptom>('files')
  const { sql, output, job, why } = SYMPTOMS[id]
  return (
    <VisualFrame id="lakehouse-table-health">
      {() => (
        <>
          <Choice label="Check" options={SYMPTOM_OPTIONS} value={id} onChange={setId} />
          <CodePanel label="Spark SQL" lines={sql} />
          <CodePanel label="Output (example)" lines={output} />
          <p className="viz__note" aria-live="polite">
            {why} Job: <strong>{job}</strong>.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const BATCHES: readonly { value: Batch; label: string }[] = [
  { value: 'order', label: 'One order' },
  { value: 'minute', label: 'One minute of orders' },
  { value: 'hour', label: 'One hour of orders' },
]

/** Learn step 4: a commit has a fixed cost, so it must hold many rows. */
export function CommitBudget() {
  const [batch, setBatch] = useState<Batch>('order')
  const { perDay, busy, rows } = commitLoad(batch)
  const fits = busy < 1
  return (
    <VisualFrame id="lakehouse-commit-budget">
      {() => (
        <>
          <Choice label="One commit holds" options={BATCHES} value={batch} onChange={setBatch} />
          <div className="readouts">
            <Readout value={rows.toLocaleString('en-US')} label="orders per commit" />
            <Readout
              value={
                perDay >= 1e6
                  ? `${Math.round(perDay / 1e6)} million`
                  : perDay.toLocaleString('en-US')
              }
              label="commits and snapshots a day"
              tone={fits ? 'neutral' : 'bad'}
            />
            <Readout
              value={
                busy >= 1
                  ? `${Math.round(busy)} s`
                  : `${(busy * 60).toFixed(busy < 0.01 ? 2 : 0)} s`
              }
              label={busy >= 1 ? 'of commit work arrive every second' : 'of commit work per minute'}
              tone={fits ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note" aria-live="polite">
            {fits
              ? 'This fits: the same orders in far fewer commits, so each commit is done before the next one starts.'
              : 'This can never keep up: commits to one table happen one after the other, and each must win the pointer swap.'}{' '}
            Example: {ORDERS_PER_SECOND} orders a second, {COMMIT_SECONDS} seconds per commit.
          </p>
        </>
      )}
    </VisualFrame>
  )
}
