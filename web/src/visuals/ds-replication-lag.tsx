import { useState } from 'react'

import { MiniView } from './ds-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { Inspector, type Fact } from './kit/Inspector'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import {
  COUNTS,
  failover,
  GIT_SYNC,
  LEVELS,
  MONOTONIC,
  PERIOD_S,
  REPLAY,
  replicaView,
  STAGES,
  WAL,
  type CopyEvent,
  type CopyState,
  type Level,
  type MonotonicEvent,
  type MonotonicState,
  type OrderEvent,
  type OrderState,
} from './models/ds-consistency-views'
import {
  code,
  currentLines,
  lsn,
  machine,
  RECORD_BYTES,
  seenOnPrimary,
  STATUS,
  type Mode,
  type ReplicationState,
} from './models/ds-replication-lag'
import { PredictOnce } from './predict-once'

const records = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

function Servers({ s, still }: { s: ReplicationState; still: boolean }) {
  const dead = s.primary === 'dead'
  const promoted = s.replica === 'promoted'
  const down = s.replica === 'down'
  return (
    <Scene still={still}>
      <Place
        name="App"
        kind="process"
        stack
        empty="has not done anything yet"
        {...(s.waiting !== null && {
          state: 'waiting' as const,
          word: dead ? 'connection lost' : 'COMMIT waits',
        })}
      >
        {s.acked > 0 && (
          <Token id="acked" rev={s.acked}>
            told as saved: <strong>{STATUS[s.acked]}</strong>
          </Token>
        )}
        {s.read && (
          <Token
            id="read"
            rev={`${s.reads}`}
            from={s.read.from === 'primary' && !promoted ? 'row-primary' : 'row-replica'}
            {...(s.read.value === 'error'
              ? { state: 'failed' as const, word: 'error' }
              : s.read.stale
                ? { state: 'waiting' as const, word: 'too old' }
                : {})}
          >
            last read, from the {s.read.from}:{' '}
            <strong>{s.read.value === 'error' ? 'no answer' : STATUS[s.read.value]}</strong>
          </Token>
        )}
      </Place>
      <div className="boxes">
        <Place
          name="Primary"
          kind="process"
          empty="nothing left"
          {...(dead ? { state: 'failed' as const, word: 'dead' } : { word: 'running' })}
        >
          {!dead && (
            <Token id="row-primary" rev={seenOnPrimary(s)}>
              queries see <strong>{STATUS[seenOnPrimary(s)]}</strong>
            </Token>
          )}
        </Place>
        <Place
          name="Replica"
          kind="process"
          empty="no answer"
          {...(down
            ? { state: 'failed' as const, word: 'down' }
            : promoted
              ? { state: 'active' as const, word: 'new primary' }
              : { word: 'running' })}
        >
          {!down && (
            <Token id="row-replica" rev={s.replayed}>
              queries see <strong>{STATUS[s.replayed]}</strong>
            </Token>
          )}
        </Place>
      </div>
      <div className="boxes">
        <Place
          name="WAL of the primary"
          kind="store"
          stack
          empty={dead ? 'gone with the disk' : 'no new records'}
          {...(dead && { state: 'failed' as const, word: 'lost' })}
        >
          {!dead &&
            records(s.written).map((n) => (
              <Token key={n} id={`p-${n}`}>
                {lsn(n)} <strong>{STATUS[n]}</strong>
              </Token>
            ))}
        </Place>
        <Place name="WAL of the replica" kind="store" stack empty="no new records">
          {records(s.received).map((n) => {
            const look: { state: PartState; word: string } =
              n <= s.replayed
                ? { state: 'idle', word: 'replayed' }
                : n <= s.flushed
                  ? { state: 'active', word: 'on disk' }
                  : { state: 'waiting', word: 'received' }
            return (
              <Token key={n} id={`r-${n}`} from={`p-${n}`} rev={look.word} {...look}>
                {lsn(n)} <strong>{STATUS[n]}</strong>
              </Token>
            )
          })}
        </Place>
      </div>
    </Scene>
  )
}

function facts(s: ReplicationState): Fact[] {
  const linked = s.primary === 'up' && s.replica === 'up'
  const position = (n: number) =>
    linked ? lsn(n) : s.primary === 'dead' ? 'no answer' : 'no replica connected'
  return [
    {
      name: 'pg_current_wal_flush_lsn()',
      value: s.primary === 'up' ? lsn(s.written) : 'no answer',
    },
    { name: 'sent_lsn', value: position(s.received) },
    { name: 'flush_lsn', value: position(s.flushed) },
    { name: 'replay_lsn', value: position(s.replayed) },
  ]
}

function Cluster({ mode, still }: { mode: Mode; still: boolean }) {
  const [m] = useState(() => machine(mode))
  const sim = useSim(m)
  const { s } = sim.state
  const behind = (s.written - s.replayed) * RECORD_BYTES
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="Postgres cluster and the app’s first update"
            lines={code(mode)}
            current={currentLines(mode, s)}
          />
          <Inspector
            label="pg_stat_replication, on the primary"
            facts={facts(s)}
            before={sim.before && facts(sim.before.s)}
          />
          <div className="readouts">
            <Readout
              value={s.primary === 'dead' ? '–' : `${behind}`}
              label="bytes of WAL not replayed"
            />
            <Readout
              value={String(s.lost)}
              label="saved updates lost"
              tone={s.lost > 0 ? 'bad' : 'neutral'}
            />
          </div>
          <p className="viz__note">Example log positions; every update here is 160 bytes of WAL.</p>
        </>
      }
    >
      <Servers s={s} still={still} />
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="The app"
        actions={[
          { label: 'Update order 1042', event: { type: 'write' } },
          { label: 'Read from the primary', event: { type: 'read', from: 'primary' } },
          { label: 'Read from the replica', event: { type: 'read', from: 'replica' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="The WAL"
        actions={[
          { label: 'Send', event: { type: 'send' } },
          { label: 'Flush on the replica', event: { type: 'flush' } },
          { label: 'Replay', event: { type: 'replay' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Break it"
        actions={[
          {
            label: s.replica === 'down' ? 'Bring the replica back' : 'Stop the replica',
            event: { type: 'replica' },
          },
          { label: 'Primary dies', event: { type: 'crash' } },
          { label: 'Promote the replica', event: { type: 'promote' } },
        ]}
      />
    </SimColumns>
  )
}

const MODES = [
  { value: 'async', label: 'Async' },
  { value: 'sync-on', label: 'Sync (on)' },
  { value: 'remote-apply', label: 'Sync (remote_apply)' },
] as const

export default function DsReplicationLag() {
  const [mode, setMode] = useState<Mode>('async')
  return (
    <VisualFrame id="ds-replication-lag">
      {({ reducedMotion }) => (
        <>
          <Choice label="Commit mode" options={MODES} value={mode} onChange={setMode} />
          <Cluster key={mode} mode={mode} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const SIZES = [
  { value: '1', label: 'instances: 1' },
  { value: '3', label: 'instances: 3' },
] as const

function Failover({ instances, still }: { instances: 1 | 3; still: boolean }) {
  const [m] = useState(() => failover(instances))
  const sim = useSim(m)
  const s = sim.state
  const role = (n: number) => (s.primary === n ? 'primary' : 'replica')
  return (
    <>
      <Scene still={still}>
        <Place
          name="Airflow, Polaris, Keycloak, Metabase"
          kind="process"
          {...(s.primary === null
            ? { state: 'failed' as const, word: 'stopped' }
            : { word: 'working' })}
        >
          <Token id="target" rev={String(s.primary)}>
            {s.primary === null
              ? 'platform-pg-rw has no primary behind it'
              : `write through platform-pg-rw to platform-pg-${s.primary}`}
          </Token>
        </Place>
        <div className="boxes boxes--3">
          {(instances === 1 ? [1] : [1, 2, 3]).map((n) => {
            const up = n !== 1 || s.nodeUp
            return (
              <Place
                key={n}
                name={`Node ${n}`}
                kind="process"
                empty="nothing runs here"
                {...(!up && { state: 'failed' as const, word: 'lost' })}
              >
                {up && (
                  <Token
                    id={`pg-${n}`}
                    rev={role(n)}
                    state={s.primary === n ? 'active' : 'idle'}
                    word={role(n)}
                  >
                    platform-pg-{n}
                  </Token>
                )}
              </Place>
            )
          })}
        </div>
      </Scene>
      <MiniSim
        sim={sim}
        label="Node 1"
        actions={[
          { label: 'Lose node 1', event: { type: 'lose' as const } },
          { label: 'Fail over', event: { type: 'promote' as const } },
          { label: 'Node 1 returns', event: { type: 'back' as const } },
        ]}
      />
    </>
  )
}

/** Learn step 1: what a second copy buys. */
export function DsOneOrThree() {
  const [size, setSize] = useState<'1' | '3'>('1')
  return (
    <VisualFrame id="ds-one-or-three">
      {({ reducedMotion }) => (
        <>
          <Choice label="The cluster" options={SIZES} value={size} onChange={setSize} />
          <Failover key={size} instances={size === '1' ? 1 : 3} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: whole transactions, in order, later. */
export function DsWalOrder() {
  return (
    <MiniView<OrderState, OrderEvent>
      id="ds-wal-order"
      machine={REPLAY}
      label="On the replica"
      actions={() => [{ label: 'Replay the next record', event: { type: 'replay' } }]}
    >
      {({ state: { replayed } }) => {
        const v = replicaView(replayed)
        return (
          <div className="boxes boxes--3">
            <Place name="WAL received by the replica" kind="store" stack>
              {WAL.map((r, i) => (
                <Token
                  key={r}
                  id={`wal-${i}`}
                  rev={String(i < replayed)}
                  {...(i < replayed ? { word: 'replayed' } : { state: 'waiting', word: 'waits' })}
                >
                  {r}
                </Token>
              ))}
            </Place>
            <Place name="What a report on the replica sees" stack>
              <Token id="orders" rev={v.orders}>
                orders for product 7: <strong>{v.orders}</strong>
              </Token>
              <Token id="stock" rev={v.stock}>
                items left in stock: <strong>{v.stock}</strong>
              </Token>
              <Token id="sum">together: {v.orders + v.stock}, as it must be</Token>
            </Place>
          </div>
        )
      }}
    </MiniView>
  )
}

const LEVEL_OPTIONS = (Object.keys(LEVELS) as Level[]).map((value) => ({ value, label: value }))

/** Learn step 3: one commit, four places it can wait for. */
export function DsCommitLevels() {
  const [level, setLevel] = useState<Level>('on')
  const { stages, gives } = LEVELS[level]
  return (
    <VisualFrame id="ds-commit-levels">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="synchronous_commit, with one synchronous replica"
            options={LEVEL_OPTIONS}
            value={level}
            onChange={setLevel}
          />
          <Scene still={reducedMotion}>
            <Place name="The way of one commit" stack>
              {STAGES.map((x, i) => (
                <Token
                  key={x.place}
                  id={x.place}
                  rev={String(i < stages)}
                  {...(i < stages
                    ? { state: 'active' as const, word: 'COMMIT waits for it' }
                    : { state: 'stale' as const, word: 'happens later' })}
                >
                  {x.place}, after {x.ms} ms
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="stepper__caption" aria-live="polite">
            COMMIT returns after {STAGES[stages - 1]?.ms} ms. {gives}
          </p>
          <p className="viz__note">Example times. The replay takes longer on a busy replica.</p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: reads that go back in time. */
export function DsMonotonicReads() {
  return (
    <MiniView<MonotonicState, MonotonicEvent>
      id="ds-monotonic-reads"
      machine={MONOTONIC}
      label="Do"
      actions={(s) => [
        { label: 'Reload the page', event: { type: 'read' } },
        { label: 'Replica 2 replays one change', event: { type: 'catch-up' } },
        { label: s.sticky ? 'Use both replicas' : 'Stay on replica 1', event: { type: 'stick' } },
      ]}
    >
      {({ state: s }) => (
        <>
          <div className="boxes">
            {s.at.map((at, i) => (
              <Place
                key={i}
                name={`Replica ${i + 1}`}
                kind="process"
                word={at === COUNTS.length - 1 ? 'up to date' : 'behind'}
              >
                <Token id={`replica-${i + 1}`} rev={at}>
                  {COUNTS[at]} open incidents
                </Token>
              </Place>
            ))}
          </div>
          <Place name="What the user saw" empty="nothing yet">
            {s.seen.map((x, i) => {
              const back = i > 0 && x.value > (s.seen[i - 1]?.value ?? 0)
              return (
                <Token
                  key={i}
                  id={`seen-${i}`}
                  from={`replica-${x.replica}`}
                  {...(back && { state: 'failed' as const, word: 'back in time' })}
                >
                  {x.value}
                </Token>
              )
            })}
          </Place>
        </>
      )}
    </MiniView>
  )
}

/** Learn step 5: eventual, with a bound. */
export function DsGitSyncLag() {
  return (
    <MiniView<CopyState, CopyEvent>
      id="ds-git-sync-lag"
      machine={GIT_SYNC}
      label="Do"
      actions={(s) => [
        { label: 'Merge a change', event: { type: 'merge' } },
        { label: 'Wait 10 s', event: { type: 'time' } },
        { label: s.gitUp ? 'Git goes down' : 'Git comes back', event: { type: 'git' } },
      ]}
    >
      {({ state: s }) => (
        <div className="boxes">
          <Place
            name="Branch in Git"
            kind="store"
            {...(!s.gitUp && { state: 'failed' as const, word: 'down' })}
          >
            <Token id="git" rev={s.git}>
              commit <strong>{s.git}</strong>
            </Token>
          </Place>
          <Place
            name="Copy that Airflow reads"
            kind="store"
            word={s.copy === s.git ? 'up to date' : 'behind'}
          >
            <Token
              id="copy"
              rev={s.copy}
              from="git"
              state={s.copy === s.git ? 'idle' : 'waiting'}
              word=""
            >
              commit <strong>{s.copy}</strong>
            </Token>
            <Token id="since" rev={s.since}>
              next pull in {PERIOD_S - s.since} s
            </Token>
          </Place>
        </div>
      )}
    </MiniView>
  )
}
