import { useState } from 'react'

import { MiniScene } from './gitops-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  BAD,
  code,
  GOOD,
  head,
  health,
  pods,
  ROLLBACK,
  seen,
  syncStatus,
} from './models/gitops-rollback'
import {
  blocked,
  dayTime,
  digest,
  FETCH,
  LAST_HOUR,
  PLAIN,
  pullMachine,
  SEAL,
  SEALED,
  token,
  undo,
  type FetchEvent,
  type FetchState,
  type Pin,
  type PullEvent,
  type PullState,
  type SealEvent,
  type SealState,
  type UndoWith,
} from './models/gitops-secret-views'
import { PredictOnce } from './predict-once'

export default function GitopsRollback() {
  const sim = useSim(ROLLBACK)
  const { s } = sim.state
  const { serving, failing } = pods(s.live)
  const sync = syncStatus(s)
  const behind = s.seen !== s.commits.length - 1
  return (
    <VisualFrame id="gitops-rollback">
      {({ reducedMotion }) => (
        <SimColumns
          side={
            <>
              <CodePanel
                label="Policy, Git and sync history"
                lines={code(s)}
                {...(sim.event?.type === 'toggle-auto'
                  ? { current: 2 }
                  : sim.event?.type === 'revert'
                    ? { current: 4 }
                    : sim.before && sim.before.s.history.length !== s.history.length
                      ? { current: code(s).length - 1 }
                      : {})}
              />
              <div className="readouts">
                <Readout
                  value={sync}
                  label="sync: does the cluster match the commit Argo CD has seen?"
                  tone={sync === 'Synced' ? 'good' : 'bad'}
                />
                <Readout
                  value={health(s)}
                  label="health of the Deployment"
                  tone={health(s) === 'Healthy' ? 'good' : 'bad'}
                />
                <Readout
                  value={head(s).tag === GOOD ? 'yes' : 'no'}
                  label="Git holds the good tag"
                  tone={head(s).tag === GOOD ? 'good' : 'bad'}
                />
              </div>
              <p className="viz__note">
                Example ids and tags. A rollout takes no time here. In a real cluster the health is
                Progressing first, and Degraded after 10 minutes without progress.
              </p>
            </>
          }
        >
          <Scene still={reducedMotion}>
            <Place name="Git, branch main" kind="store" stack>
              {s.commits.slice(-3).map((c) => (
                <Token key={c.id} id={c.id} {...(c === head(s) && { word: 'newest' })}>
                  {c.id} {c.message}
                </Token>
              ))}
            </Place>
            <Place
              name="Argo CD"
              kind="process"
              stack
              word={s.auto ? 'auto-sync, self-heal' : 'auto-sync off'}
            >
              <Token
                id="compare"
                rev={`${s.seen} ${s.live.tag} ${s.live.replicas}`}
                {...(sync === 'Synced'
                  ? { word: sync }
                  : { state: 'waiting' as const, word: sync })}
              >
                commit {seen(s).id} wants {seen(s).tag} × {seen(s).replicas}
              </Token>
              {behind && (
                <Token id="behind" state="waiting" word="not fetched yet">
                  {head(s).id}
                </Token>
              )}
            </Place>
            <Place name="Cluster" kind="process" stack>
              <Token id="deployment" rev={`${s.live.tag} ${s.live.replicas}`} from="compare">
                Deployment orders-api · <strong>{s.live.tag}</strong> × {s.live.replicas}
              </Token>
              <Token id="good-pods" rev={serving} word="serving">
                ReplicaSet {GOOD}: {serving} pods
              </Token>
              {failing > 0 && (
                <Token id="bad-pods" state="failed" word="ImagePullBackOff">
                  ReplicaSet {BAD}: {failing} pod
                </Token>
              )}
            </Place>
          </Scene>
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
          <SimActions
            sim={sim}
            label="Undo the release"
            actions={[
              { label: 'git revert, then push', event: { type: 'revert' } },
              { label: 'kubectl rollout undo', event: { type: 'kubectl' } },
              { label: 'argocd app rollback 41', event: { type: 'rollback' } },
            ]}
          />
          <SimActions
            sim={sim}
            label="Around it"
            actions={[
              {
                label: s.auto ? 'Turn auto-sync off' : 'Turn auto-sync on',
                event: { type: 'toggle-auto' },
              },
              { label: 'Merge an unrelated commit', event: { type: 'unrelated' } },
              { label: 'argocd app sync', event: { type: 'sync' } },
            ]}
          />
        </SimColumns>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: only the cluster can open what Git holds. */
export function GitopsSealedSecret() {
  return (
    <MiniScene<SealState, SealEvent>
      id="gitops-sealed-secret"
      machine={SEAL}
      label="Try it"
      actions={({ stage }) => [
        stage === 'laptop'
          ? { label: 'kubeseal, then commit', event: { type: 'seal' } }
          : { label: 'Read the file in Git', event: { type: 'read' } },
        { label: 'Argo CD applies it', event: { type: 'apply' } },
        { label: 'Controller decrypts it', event: { type: 'open' } },
      ]}
    >
      {({ stage }) => (
        <>
          <div className="boxes">
            <Place name="Your laptop" kind="process" stack>
              <Token id="plain">geo-token: {PLAIN}</Token>
              <Token id="public">public key of the cluster</Token>
            </Place>
            <Place name="Git" kind="store" stack empty="no secret yet">
              {stage !== 'laptop' && (
                <Token id="sealed" from="plain" word="encrypted">
                  SealedSecret {SEALED}
                </Token>
              )}
            </Place>
          </div>
          <Place name="Cluster" kind="process" stack>
            <Token id="private">controller · private key</Token>
            {(stage === 'cluster' || stage === 'opened') && (
              <Token id="applied" from="sealed" word="encrypted">
                SealedSecret {SEALED}
              </Token>
            )}
            {stage === 'opened' && (
              <Token id="secret" from="applied" state="new" word="readable">
                Secret geo-token: {PLAIN}
              </Token>
            )}
          </Place>
        </>
      )}
    </MiniScene>
  )
}

/** Learn step 2: a value travels in three copies. */
export function GitopsExternalSecret() {
  return (
    <MiniScene<FetchState, FetchEvent>
      id="gitops-external-secret"
      machine={FETCH}
      label="Try it"
      actions={() => [
        { label: 'Rotate in Vault', event: { type: 'rotate' } },
        { label: 'refreshInterval is over', event: { type: 'refresh' } },
        { label: 'Kubelet updates the file', event: { type: 'mount' } },
      ]}
    >
      {(s) => (
        <div className="boxes">
          <Place name="Vault" kind="store" stack>
            <Token id="vault" rev={s.vault}>
              geo/api · <strong>{token(s.vault)}</strong>
            </Token>
          </Place>
          <Place name="Secret geo-token" stack>
            <Token
              id="secret"
              rev={s.secret}
              from="vault"
              {...(s.secret === s.vault
                ? { word: 'current' }
                : { state: 'waiting' as const, word: 'old copy' })}
            >
              <strong>{token(s.secret)}</strong>
            </Token>
          </Place>
          <Place name="Pod geo-api" kind="process" stack>
            <Token
              id="file"
              rev={s.file}
              from="secret"
              {...(s.file === s.vault
                ? { word: 'current' }
                : { state: 'waiting' as const, word: 'old copy' })}
            >
              /etc/geo/token: <strong>{token(s.file)}</strong>
            </Token>
          </Place>
        </div>
      )}
    </MiniScene>
  )
}

const PINS = [
  { value: 'tag', label: 'tag 2.4.0' },
  { value: 'digest', label: 'digest' },
] as const

function PullScene({ pin, still }: { pin: Pin; still: boolean }) {
  const [machine] = useState(() => pullMachine(pin))
  const sim = useSim<PullState, PullEvent>(machine)
  const s = sim.state
  return (
    <>
      <Scene still={still}>
        <div className="boxes">
          <Place name="Git" kind="store" stack>
            <Token id="git">geo-api{pin === 'tag' ? ':2.4.0' : `@${digest(1)}`}</Token>
          </Place>
          <Place name="Registry" kind="store" stack>
            <Token id="tag" rev={s.tag}>
              2.4.0 → <strong>{digest(s.tag)}</strong>
            </Token>
          </Place>
        </div>
        <Place name="Pods" kind="process" stack>
          {s.pods.map((p) => (
            <Token
              key={p.node}
              id={`node-${p.node}`}
              from="tag"
              {...(p.build === 1
                ? { word: 'tested' }
                : { state: 'failed' as const, word: 'not tested' })}
            >
              node-{p.node} · {digest(p.build)}
            </Token>
          ))}
        </Place>
      </Scene>
      <MiniSim<PullState, PullEvent>
        sim={sim}
        label="Try it"
        actions={[
          { label: 'Push the tag again', event: { type: 'push' } },
          { label: 'A pod moves to a new node', event: { type: 'move' } },
        ]}
      />
    </>
  )
}

/** Learn step 3: what a tag and a digest promise. */
export function GitopsTagDigest() {
  const [pin, setPin] = useState<Pin>('tag')
  return (
    <VisualFrame id="gitops-tag-digest">
      {({ reducedMotion }) => (
        <>
          <Choice label="Git names the image by" options={PINS} value={pin} onChange={setPin} />
          <PullScene key={pin} pin={pin} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const UNDO = [
  { value: 'nothing', label: 'Nothing yet' },
  { value: 'revert', label: 'git revert e19b6a8' },
  { value: 'rollback', label: 'argocd app rollback' },
] as const

/** Learn step 4: a revert undoes one commit, a rollback goes back in time. */
export function GitopsUndoScope() {
  const [how, setHow] = useState<UndoWith>('nothing')
  const { log, git, live } = undo(how)
  const drift = git.memory !== live.memory || git.replicas !== live.replicas
  return (
    <VisualFrame id="gitops-undo-scope">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Too little memory for dq-api. Undo with"
            options={UNDO}
            value={how}
            onChange={setHow}
          />
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Git log" kind="store" stack>
                {log.map((c) => (
                  <Token key={c.id} id={c.id}>
                    {c.id} {c.message}
                  </Token>
                ))}
              </Place>
              <Place
                name="Cluster"
                kind="process"
                stack
                {...(drift && { state: 'waiting' as const, word: 'OutOfSync' })}
              >
                <Token
                  id="memory"
                  rev={live.memory}
                  {...(live.memory === '64Mi' && { state: 'failed' as const, word: 'too low' })}
                >
                  memory <strong>{live.memory}</strong>
                </Token>
                <Token id="replicas" rev={live.replicas}>
                  replicas <strong>{live.replicas}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {how === 'nothing'
              ? 'The bad commit is not the newest one: a good change came after it.'
              : how === 'revert'
                ? 'A new commit undoes e19b6a8 only. The 4 replicas stay, and Git and cluster agree.'
                : 'With auto-sync off, Argo CD deploys the state before e19b6a8. The good change is gone too: 2 replicas. Git still holds the bad value.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: what a deny window blocks, and when. */
export function GitopsSyncWindow() {
  const [hour, setHour] = useState(4)
  const [manual, setManual] = useState(true)
  const closed = blocked(hour)
  return (
    <VisualFrame id="gitops-sync-window">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="Now (UTC)"
              min={0}
              max={LAST_HOUR}
              step={2}
              value={hour}
              onChange={setHour}
              format={dayTime}
            />
            <Toggle label="manualSync: true" pressed={manual} onChange={setManual} />
          </div>
          <Scene still={reducedMotion}>
            <Place
              name="Deny window, Fri 18:00 for 64h"
              stack
              {...(closed
                ? { state: 'active' as const, word: 'active' }
                : { state: 'stale' as const, word: 'not active' })}
            >
              <Token
                id="auto"
                rev={String(closed)}
                {...(closed ? { state: 'failed' as const, word: 'blocked' } : { word: 'runs' })}
              >
                automated sync and self-heal
              </Token>
              <Token
                id="manual"
                rev={String(closed && !manual)}
                {...(closed && !manual
                  ? { state: 'failed' as const, word: 'blocked' }
                  : { word: 'allowed' })}
              >
                argocd app sync, by hand
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {closed
              ? `New commits wait as OutOfSync until Monday 10:00.${manual ? ' On-call can still sync by hand.' : ' Without manualSync, on-call cannot sync either.'}`
              : 'Outside the window every sync works as usual.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
