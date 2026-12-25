import { useState } from 'react'

import { MiniScene } from './gitops-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token, type PartState } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  APPLIED,
  clock,
  FOLDERS,
  GIT_REPLICAS,
  healthOf,
  JITTER_S,
  LOOP,
  POLL_S,
  reactions,
  SITUATIONS,
  syncOf,
  wanted,
  waitFor,
  type Folder,
  type LoopEvent,
  type LoopState,
  type Situation,
} from './models/gitops-loop-views'
import {
  code,
  compare,
  currentLine,
  DEFAULTS,
  differences,
  health,
  nextReplicas,
  reconcile,
  scaleTo,
  sha,
  syncStatus,
  type Difference,
  type Mode,
  type Policy,
} from './models/gitops-reconcile-loop'
import { PredictOnce } from './predict-once'

const MODES = [
  { value: 'manual', label: 'Manual sync' },
  { value: 'automated', label: 'Automated sync' },
] as const

const LOOK: Record<Difference, { state?: PartState; word: string }> = {
  same: { word: 'Synced' },
  differs: { state: 'waiting', word: 'OutOfSync' },
  missing: { state: 'failed', word: 'OutOfSync, missing' },
  extra: { state: 'stale', word: 'OutOfSync, needs pruning' },
  gone: { state: 'stale', word: 'in neither' },
}

function Loop({ policy, still }: { policy: Policy; still: boolean }) {
  const [machine] = useState(() => reconcile(policy))
  const sim = useSim(machine)
  const { s } = sim.state
  const found = compare(s.seen, s.live)
  const changed = differences(s)
  const line = currentLine(
    sim.before?.s ?? null,
    sim.event && sim.event.type !== 'predict' ? sim.event : null,
  )
  const behind = s.seen.rev !== s.git.rev
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label="The Application, shortened"
            lines={code(policy)}
            {...(line !== undefined && { current: line })}
          />
          <div className="readouts">
            <Readout
              value={syncStatus(s)}
              label="sync: does the cluster match the commit Argo CD has seen?"
              tone={changed === 0 ? 'good' : 'bad'}
            />
            <Readout
              value={health(s)}
              label="health: does it work?"
              tone={health(s) === 'Healthy' ? 'good' : 'bad'}
            />
            <Readout
              value={String(changed)}
              label="resources that differ"
              tone={changed === 0 ? 'good' : 'bad'}
            />
          </div>
          <p className="viz__note">
            Example commits and numbers. New pods are healthy at once here; in a real cluster the
            health is Progressing first.
          </p>
        </>
      }
    >
      <Scene still={still}>
        <Place name="Git, branch main" kind="store" stack word={`commit ${sha(s.git.rev)}`}>
          <Token id="git-deployment" rev={s.git.replicas}>
            deployment.yaml · replicas <strong>{s.git.replicas}</strong>
          </Token>
          {s.git.flags && <Token id="git-flags">flags.yaml · ConfigMap orders-flags</Token>}
        </Place>
        <Place
          name="Argo CD compares"
          kind="process"
          stack
          {...(behind
            ? { state: 'waiting' as const, word: `has seen ${sha(s.seen.rev)}` }
            : { word: `has seen ${sha(s.seen.rev)}` })}
        >
          <Token
            id="compare-deployment"
            rev={`${s.seen.replicas} ${s.live.replicas}`}
            from="git-deployment"
            {...LOOK[found['Deployment orders-api']]}
          >
            Deployment: Git {s.seen.replicas}, live {s.live.replicas ?? 'none'}
          </Token>
          <Token
            id="compare-flags"
            rev={`${s.seen.flags} ${s.live.flags}`}
            {...LOOK[found['ConfigMap orders-flags']]}
          >
            ConfigMap: Git {s.seen.flags ? 'yes' : 'no'}, live {s.live.flags ? 'yes' : 'no'}
          </Token>
        </Place>
        <Place name="Cluster, namespace orders" kind="process" stack empty="no objects left">
          {s.live.replicas !== null && (
            <Token id="live-deployment" rev={s.live.replicas} from="compare-deployment">
              Deployment orders-api · replicas <strong>{s.live.replicas}</strong>
            </Token>
          )}
          {s.live.flags && (
            <Token id="live-flags" from="compare-flags">
              ConfigMap orders-flags
            </Token>
          )}
        </Place>
      </Scene>
      <SimPlayer sim={sim} />
      <PredictOnce sim={sim} />
      <SimActions
        sim={sim}
        label="Change Git"
        actions={[
          { label: `Commit: replicas ${nextReplicas(s)}`, event: { type: 'commit-replicas' } },
          {
            label: s.git.flags ? 'Commit: delete orders-flags' : 'Commit: add orders-flags',
            event: { type: 'commit-flags' },
          },
        ]}
      />
      <SimActions
        sim={sim}
        label="Change the cluster by hand"
        actions={[
          { label: `kubectl scale --replicas=${scaleTo(s)}`, event: { type: 'scale' } },
          { label: 'kubectl delete deploy', event: { type: 'delete' } },
        ]}
      />
      <SimActions
        sim={sim}
        label="Use Argo CD"
        actions={[
          { label: 'argocd app get --refresh', event: { type: 'poll' } },
          { label: 'argocd app sync --prune', event: { type: 'sync' } },
        ]}
      />
    </SimColumns>
  )
}

/** Another policy is another run: the simulation starts again. */
export default function GitopsReconcileLoop() {
  const [policy, setPolicy] = useState(DEFAULTS)
  return (
    <VisualFrame id="gitops-reconcile-loop">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice<Mode>
              label="Sync policy"
              options={MODES}
              value={policy.mode}
              onChange={(mode) => setPolicy({ ...policy, mode })}
            />
            {policy.mode === 'automated' && (
              <>
                <Toggle
                  label="selfHeal"
                  pressed={policy.selfHeal}
                  onChange={(selfHeal) => setPolicy({ ...policy, selfHeal })}
                />
                <Toggle
                  label="prune"
                  pressed={policy.prune}
                  onChange={(prune) => setPolicy({ ...policy, prune })}
                />
              </>
            )}
          </div>
          <Loop key={JSON.stringify(policy)} policy={policy} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: the agent pulls and corrects, again and again. */
export function GitopsAgentLoop() {
  return (
    <MiniScene<LoopState, LoopEvent>
      id="gitops-agent-loop"
      machine={LOOP}
      label="Try it"
      actions={() => [
        { label: 'Merge a change', event: { type: 'merge' } },
        { label: 'Edit the cluster by hand', event: { type: 'edit' } },
        { label: 'Agent looks again', event: { type: 'loop' } },
      ]}
    >
      {(s, sim) => (
        <div className="boxes">
          <Place name="Git" kind="store" stack word={`${s.commits.length} in the log`}>
            {s.commits.slice(-3).map((level, i) => {
              const n = Math.max(0, s.commits.length - 3) + i + 1
              return (
                <Token key={n} id={`commit-${n}`}>
                  commit {n} · log level {level}
                </Token>
              )
            })}
          </Place>
          <Place
            name="Cluster"
            kind="process"
            stack
            {...(s.live !== wanted(s) && {
              state: 'waiting' as const,
              word: 'differs from Git',
            })}
          >
            <Token
              id="live"
              rev={s.live}
              {...(sim.event?.type === 'loop' && { from: `commit-${s.commits.length}` })}
            >
              dq-api · log level <strong>{s.live}</strong>
            </Token>
            <Token id="agent" rev={s.pulled}>
              agent · has pulled commit {s.pulled}
            </Token>
          </Place>
        </div>
      )}
    </MiniScene>
  )
}

const FOLDER_OPTIONS = [
  { value: 'plain', label: 'YAML files' },
  { value: 'kustomize', label: 'kustomization.yaml' },
  { value: 'helm', label: 'Chart.yaml' },
] as const

/** Learn step 2: the folder decides the tool; the result is always plain objects. */
export function GitopsAppRender() {
  const [folder, setFolder] = useState<Folder>('kustomize')
  const { files, tool, lines } = FOLDERS[folder]
  return (
    <VisualFrame id="gitops-app-render">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The folder in spec.source.path holds"
            options={FOLDER_OPTIONS}
            value={folder}
            onChange={setFolder}
          />
          <Scene still={reducedMotion}>
            <Place name="Folder geo-api in Git" kind="store" stack>
              <Token id="files" rev={folder}>
                {files}
              </Token>
            </Place>
            <Place name="Argo CD renders it" kind="process" stack>
              <Token id="tool" rev={folder} from="files">
                {tool}
              </Token>
            </Place>
          </Scene>
          <CodePanel
            label="One of the objects it applies, shortened"
            lines={[...lines, ...APPLIED]}
          />
          <p className="viz__note" aria-live="polite">
            The result is plain Kubernetes objects, whichever tool made them. The tracking-id tells
            Argo CD that this Service belongs to the Application geo-api.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const SITUATION_OPTIONS = (Object.keys(SITUATIONS) as Situation[]).map((value) => ({
  value,
  label: SITUATIONS[value].label,
}))

/** Learn step 3: sync compares two specs, health looks at the pods. */
export function GitopsTwoStatuses() {
  const [situation, setSituation] = useState<Situation>('scaled')
  const { live, why } = SITUATIONS[situation]
  const sync = syncOf(live)
  const state = healthOf(live)
  return (
    <VisualFrame id="gitops-two-statuses">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="What happened to geo-api"
            options={SITUATION_OPTIONS}
            value={situation}
            onChange={setSituation}
          />
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place
                name="Sync"
                stack
                {...(sync === 'Synced'
                  ? { word: sync }
                  : { state: 'waiting' as const, word: sync })}
              >
                <Token id="git">Git: replicas {GIT_REPLICAS}</Token>
                <Token id="live" rev={live.replicas ?? 0}>
                  Live: {live.replicas === null ? 'no Deployment' : `replicas ${live.replicas}`}
                </Token>
              </Place>
              <Place
                name="Health"
                stack
                {...(state === 'Healthy'
                  ? { word: state }
                  : state === 'Progressing'
                    ? { state: 'waiting' as const, word: state }
                    : { state: 'failed' as const, word: state })}
              >
                <Token id="pods" rev={`${live.updated} ${live.available}`}>
                  Pods: {live.updated}
                </Token>
                <Token id="ready" rev={live.available}>
                  Ready: {live.available}
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {why}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: which changes each switch undoes. */
export function GitopsSyncSwitches() {
  const [switches, setSwitches] = useState({ selfHeal: false, prune: false })
  const rows = reactions(switches)
  return (
    <VisualFrame id="gitops-sync-switches">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle
              label="selfHeal"
              pressed={switches.selfHeal}
              onChange={(selfHeal) => setSwitches({ ...switches, selfHeal })}
            />
            <Toggle
              label="prune"
              pressed={switches.prune}
              onChange={(prune) => setSwitches({ ...switches, prune })}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Automated sync is on. What happens with" stack>
              {rows.map((r, i) => (
                <Token
                  key={r.change}
                  id={`change-${i}`}
                  rev={r.what}
                  {...(r.undone
                    ? { state: 'active' as const, word: r.what }
                    : { state: 'stale' as const, word: r.what })}
                >
                  {r.change}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {switches.selfHeal && switches.prune
              ? 'The cluster now follows Git in both directions. Only the protected volume stays.'
              : switches.selfHeal
                ? 'selfHeal undoes changes to objects that Git describes. It deletes nothing.'
                : switches.prune
                  ? 'prune deletes objects that Git no longer has. A live edit still stays.'
                  : 'With both switches off, only new commits are applied.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 5: how long a merged commit waits. */
export function GitopsPollClock() {
  const [since, setSince] = useState(90)
  const [webhook, setWebhook] = useState(false)
  const { least, most } = waitFor(since)
  return (
    <VisualFrame id="gitops-poll-clock">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Slider
              label="You merge this long after the last look"
              min={0}
              max={POLL_S - 10}
              step={10}
              value={since}
              onChange={setSince}
              format={(v) => `${v} s`}
            />
            <Toggle label="Git webhook" pressed={webhook} onChange={setWebhook} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="Argo CD and Git" stack>
              <Token id="last">{clock(0)} · Argo CD looks at Git</Token>
              <Token id="merge" rev={since}>
                {clock(since)} · you merge a commit
              </Token>
              <Token id="next" rev={`${webhook}`} state="active" word="sees the commit">
                {webhook
                  ? `${clock(since)} · Git calls Argo CD`
                  : `between ${clock(POLL_S)} and ${clock(POLL_S + JITTER_S)} · next look`}
              </Token>
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {webhook
              ? 'The webhook tells Argo CD to look now. The polling goes on as a safety net.'
              : `Your commit waits ${least} to ${most} s. The polling time is ${POLL_S} s plus up to ${JITTER_S} s of random delay, so not all apps ask Git at the same moment.`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
