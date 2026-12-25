import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { CheckList, Choice, Readout } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  ACCOUNT,
  CODE,
  current,
  MACHINE,
  RESULT,
  WORKER_GB,
  type Compute,
  type PlanesState,
  type Stage,
} from './models/dbx-platform-planes'
import {
  ACTIONS,
  GRANTS,
  LEVELS,
  missing,
  RUNNERS,
  STOP,
  type Action,
  type Grant,
  type Runner,
  type StopEvent,
  type StopState,
} from './models/dbx-planes-views'
import { PredictOnce } from './predict-once'

const COMPUTE: readonly { value: Compute; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'serverless', label: 'Serverless' },
]
const ORDER: readonly Stage[] = ['idle', 'accepted', 'sent', 'allowed', 'read', 'counted', 'done']

function PlanesScene({ s, still }: { s: PlanesState; still: boolean }) {
  const at = ORDER.indexOf(s.stage)
  const passed = (stage: Stage) => at >= ORDER.indexOf(stage)
  const denied = s.stage === 'denied'
  return (
    <Scene still={still}>
      <Place name="Your browser">
        {s.stage === 'idle' && <Token id="query">your query</Token>}
        {denied && (
          <Token id="error" from="uc" state="failed" word="no permission">
            query failed
          </Token>
        )}
        {s.stage === 'done' && (
          <Token id="result" state="new" word="result">
            {RESULT}
          </Token>
        )}
        {!denied && at > 0 && s.stage !== 'done' && (
          <span className="box__empty">waits for the result</span>
        )}
      </Place>
      <Place
        name="Control plane"
        kind="process"
        {...(s.controlUp
          ? { word: 'Databricks account' }
          : { state: 'failed' as const, word: 'not available' })}
      >
        {s.stage === 'accepted' && (
          <Token id="query" state="active" word="received">
            your query
          </Token>
        )}
        <Token
          id="uc"
          rev={`${s.granted}${s.stage === 'allowed' || denied}`}
          {...(s.stage === 'allowed'
            ? { state: 'active', word: 'allowed' }
            : denied
              ? { state: 'failed', word: 'refused' }
              : {})}
        >
          Unity Catalog: SELECT on orders {s.granted ? 'given' : 'not given'}
        </Token>
      </Place>
      <Place
        name="Compute plane"
        kind="process"
        word={ACCOUNT[s.compute]}
        empty="no work for this query"
      >
        {s.stage === 'sent' && (
          <Token id="query" state="active" word="to run">
            your query
          </Token>
        )}
        {s.stage === 'allowed' && <Token id="query">your query, may read orders</Token>}
        {s.stage === 'read' && (
          <>
            <Token id="w1" from="december" state="active" word="in memory">
              worker 1: 4 files, {WORKER_GB} GB
            </Token>
            {s.lost ? (
              <Token id="w2" rev="lost" state="failed" word="lost">
                worker 2
              </Token>
            ) : (
              <Token id="w2" rev={s.readGb} from="december" state="active" word="in memory">
                worker 2: 4 files, {WORKER_GB} GB
              </Token>
            )}
          </>
        )}
        {s.stage === 'counted' && (
          <Token id="result" from="w1" state="new" word="counted">
            {RESULT}
          </Token>
        )}
      </Place>
      <Place name="Cloud storage with your tables" kind="store">
        <Token id="december" {...(s.stage === 'read' && { state: 'active', word: 'read' })}>
          orders: 8 December files
        </Token>
        <Token id="older" {...(passed('read') && { state: 'stale', word: 'not read' })}>
          orders: older files, about 2 TB
        </Token>
      </Place>
    </Scene>
  )
}

export default function DbxPlatformPlanes() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="dbx-platform-planes">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Compute"
              options={COMPUTE}
              value={s.compute}
              onChange={(compute) => sim.send({ type: 'set', compute })}
            />
          </div>
          <SimColumns
            side={
              <>
                <CodePanel label="SQL in a notebook cell" lines={CODE} current={current(s)} />
                <div className="readouts">
                  <Readout value={`${s.readGb} GB`} label="read by the compute" />
                  <Readout
                    value={s.stage === 'done' ? RESULT : '0 rows'}
                    label="sent to your browser"
                  />
                </div>
                <p className="viz__note">The sizes are an example.</p>
              </>
            }
          >
            <PlanesScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Break it"
              actions={[
                { label: 'Lose worker 2', event: { type: 'lose' } },
                {
                  label: s.controlUp ? 'Control plane goes away' : 'Control plane comes back',
                  event: { type: 'control' },
                },
                {
                  label: s.granted ? 'Take SELECT away' : 'Give SELECT back',
                  event: { type: 'grant' },
                },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: which plane has work. */
export function PlaneJobs() {
  const [id, setId] = useState<Action>('edit')
  const a = ACTIONS[id]
  return (
    <VisualFrame id="planes-who-works">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="You"
            options={(Object.keys(ACTIONS) as Action[]).map((value) => ({
              value,
              label: ACTIONS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Control plane" kind="process">
                <Token id="control" rev={id} state="active" word="at work">
                  {a.control}
                </Token>
              </Place>
              <Place name="Compute plane" kind="process" empty="nothing to do">
                {a.compute && (
                  <Token id="compute" rev={id} from="control" state="active" word="at work">
                    {a.compute}
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <Say>{a.note}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: whose account the machines are in. */
export function WhoseMachines() {
  const [id, setId] = useState<Runner>('cluster')
  const r = RUNNERS[id]
  const machines = (
    <Token id="machines" rev={id} state="active" word="running">
      machines of the {r.label.charAt(0).toLowerCase() + r.label.slice(1)}
    </Token>
  )
  return (
    <VisualFrame id="planes-whose-machines">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Start a"
            options={(Object.keys(RUNNERS) as Runner[]).map((value) => ({
              value,
              label: RUNNERS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Your cloud account" empty="no machines">
                {r.yours && machines}
              </Place>
              <Place name="Databricks account">
                <Token id="web">control plane</Token>
                {!r.yours && machines}
              </Place>
            </Scene>
          </div>
          <Say>
            {r.yours
              ? `You pay your cloud provider for ${r.machines} machines, and your network rules apply to them. Example number.`
              : 'Databricks owns and runs the machines, in the same region. Your network rules do not cover them.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: stop the compute and see what remains. */
export function StopCompute() {
  const sim = useSim(STOP)
  const { up, inMemory, saved } = sim.state
  return (
    <VisualFrame id="planes-stop-compute">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place
                name="Memory of the cluster"
                kind="process"
                {...(up ? { word: 'running' } : { state: 'stale' as const, word: 'stopped' })}
                empty="nothing"
              >
                {inMemory && (
                  <Token id="counts" from="orders" state="active" word="in memory">
                    counts per country
                  </Token>
                )}
              </Place>
              <Place name="Cloud storage" kind="store">
                <Token id="orders">orders</Token>
                {saved && (
                  <Token id="saved" from="counts" state="new" word="table">
                    order_counts
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<StopState, StopEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Count per country', event: { type: 'count' } },
              { label: 'Write it as a table', event: { type: 'save' } },
              { label: 'Stop the cluster', event: { type: 'stop' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: one grant for each level of the name. */
export function ThreeGrants() {
  const [has, setHas] = useState<ReadonlySet<Grant>>(new Set<Grant>(['SELECT']))
  const gone = missing(has)
  const first = gone[0]
  return (
    <VisualFrame id="planes-three-grants">
      {({ reducedMotion }) => (
        <>
          <CheckList label="Lan has" options={GRANTS} value={has} onChange={setHas} />
          <Scene still={reducedMotion}>
            <Place name="SELECT * FROM main.sales.orders" stack>
              {GRANTS.map((g) => (
                <Token
                  key={g}
                  id={g}
                  rev={String(has.has(g))}
                  {...(has.has(g)
                    ? { state: 'active', word: 'given' }
                    : { state: 'failed', word: 'missing' })}
                >
                  {g} on {LEVELS[g]}
                </Token>
              ))}
            </Place>
          </Scene>
          <Say>
            {first
              ? `Refused. Lan still needs ${gone.map((g) => `${g} on ${LEVELS[g]}`).join(' and ')}.`
              : 'Allowed. The compute may read the files of this table, and Lan needed no path to them.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
