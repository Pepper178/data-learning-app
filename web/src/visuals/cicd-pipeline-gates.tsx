import { useState } from 'react'

import { MiniScene } from './gitops-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { code, run, type Failing, type State } from './models/cicd-pipeline-gates'
import {
  actionMachine,
  checkIsRed,
  digest,
  FOREIGN,
  mainIsRed,
  mergeMachine,
  REBUILD,
  REVIEWED,
  schedule,
  time,
  type ActionEvent,
  type ActionPin,
  type ActionState,
  type BuildEvent,
  type BuildState,
  type MergeEvent,
  type MergeState,
} from './models/cicd-views'

const FAILING = [
  { value: 'none', label: 'Nothing' },
  { value: 'lint', label: 'lint' },
  { value: 'test', label: 'test' },
  { value: 'scan', label: 'scan' },
] as const

const GOOD: readonly State[] = ['pass', 'merged', 'deployed']

export default function CicdPipelineGates() {
  const [failing, setFailing] = useState<Failing>('test')
  const [required, setRequired] = useState(false)
  const [buildOnce, setBuildOnce] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { failing, required, buildOnce }
  const r = run(settings)
  const at = Math.min(step, r.stages.length - 1)
  const done = at === r.stages.length - 1
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setStep(0)
    }

  return (
    <VisualFrame id="cicd-pipeline-gates">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Check that fails"
              options={FAILING}
              value={failing}
              onChange={reset(setFailing)}
            />
            <Toggle label="Required checks" pressed={required} onChange={reset(setRequired)} />
            <Toggle label="Build once" pressed={buildOnce} onChange={reset(setBuildOnce)} />
          </div>
          <StepPlayer
            captions={r.stages.map((s) => `${s.name}: ${s.state}. ${s.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ol className="box__chips" aria-label="Stages so far">
            {r.stages.slice(0, at + 1).map((s) => (
              <li
                key={s.id}
                className={`chip chip--wrap ${GOOD.includes(s.state) ? 'cat-1' : s.state === 'skipped' ? 'cat-3' : 'cat-4'}`}
              >
                {s.name}: {s.state}
              </li>
            ))}
          </ol>
          <CodePanel label="ci.yaml" lines={code(settings)} current={r.stages[at]?.line ?? 0} />
          <div className="readouts">
            <Readout
              value={done ? (r.merged ? 'merged' : 'blocked') : '…'}
              label="the pull request"
              tone={done ? (r.merged && failing !== 'none' ? 'bad' : 'good') : 'neutral'}
            />
            <Readout
              value={done ? r.prod : '…'}
              label="production runs the tested image"
              tone={
                done ? (r.prod === 'no' ? 'bad' : r.prod === 'yes' ? 'good' : 'neutral') : 'neutral'
              }
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

const JOB_LOOK = {
  passed: {},
  failed: { state: 'failed' },
  skipped: { state: 'stale' },
} as const

const FAIL_OPTIONS = [
  { value: 'none', label: 'Nothing' },
  { value: 'lint', label: 'lint' },
  { value: 'build', label: 'build' },
] as const

/** Learn step 1: jobs in a row or side by side. */
export function CiJobOrder() {
  const [needs, setNeeds] = useState(true)
  const [fails, setFails] = useState<(typeof FAIL_OPTIONS)[number]['value']>('lint')
  const { jobs, used, known } = schedule(needs, fails)
  return (
    <VisualFrame id="ci-job-order">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice label="What fails" options={FAIL_OPTIONS} value={fails} onChange={setFails} />
            <Toggle label="needs: one after another" pressed={needs} onChange={setNeeds} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="One CI run, minutes and seconds" stack>
              {jobs.map((j) => (
                <Token
                  key={j.name}
                  id={j.name}
                  rev={`${j.from} ${j.to} ${j.result}`}
                  word={j.result}
                  {...JOB_LOOK[j.result]}
                >
                  {j.name}
                  {j.result !== 'skipped' && ` · ${time(j.from)} to ${time(j.to)}`}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {fails === 'none' ? 'All green' : 'The first red result'} after {time(known)}. Runner
            time used: {time(used)}.{' '}
            {needs
              ? 'In a row, a failure stops everything after it.'
              : 'Side by side the answer can come earlier, but jobs that have started run on and cost time. scan still needs the image of build.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

function StrictScene({ strict, still }: { strict: boolean; still: boolean }) {
  const [machine] = useState(() => mergeMachine(strict))
  const sim = useSim(machine)
  const s = sim.state
  return (
    <>
      <Scene still={still}>
        <Place
          name="Branch main"
          kind="store"
          stack
          {...(mainIsRed(s) ? { state: 'failed' as const, word: 'red' } : { word: 'green' })}
        >
          <Token id="pr7">PR 7: load() is now load_orders()</Token>
          {s.merged && (
            <Token id="pr8-merged" from="pr8">
              PR 8: calls {s.fixed ? 'load_orders()' : 'load()'}
            </Token>
          )}
        </Place>
        {!s.merged && (
          <Place
            name="PR 8"
            stack
            {...(checkIsRed(s)
              ? { state: 'failed' as const, word: 'check test is red' }
              : { word: 'check test is green' })}
          >
            <Token id="pr8" rev={String(s.fixed)}>
              calls {s.fixed ? 'load_orders()' : 'load()'}
            </Token>
            <Token
              id="tested"
              rev={String(s.updated)}
              {...(!s.updated && { state: 'waiting' as const, word: 'without PR 7' })}
            >
              tested on the {s.updated ? 'newest' : 'old'} main
            </Token>
          </Place>
        )}
      </Scene>
      <MiniSim<MergeState, MergeEvent>
        sim={sim}
        label="PR 8"
        actions={[
          { label: 'Press Merge', event: { type: 'merge' } },
          { label: 'Update the branch', event: { type: 'update' } },
          { label: 'Fix the call', event: { type: 'fix' } },
        ]}
      />
    </>
  )
}

/** Learn step 2: a green check on an old main proves little. */
export function CiUpToDate() {
  const [strict, setStrict] = useState(false)
  return (
    <VisualFrame id="ci-up-to-date">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle
              label="Require branches to be up to date"
              pressed={strict}
              onChange={setStrict}
            />
          </div>
          <StrictScene key={String(strict)} strict={strict} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the same commit gives another image. */
export function CiRebuildDigest() {
  return (
    <MiniScene<BuildState, BuildEvent>
      id="ci-rebuild-digest"
      machine={REBUILD}
      label="Try it"
      actions={() => [
        { label: 'Base image is updated', event: { type: 'base' } },
        { label: 'Build the same commit again', event: { type: 'build' } },
      ]}
    >
      {(s) => {
        const first = Math.max(0, s.builds.length - 3)
        return (
          <div className="boxes">
            <Place name="What goes in" stack>
              <Token id="commit">commit 7d02f51</Token>
              <Token id="base" rev={s.base}>
                base image, libssl 3.0.<strong>{s.base}</strong>
              </Token>
            </Place>
            <Place name="Registry" kind="store" stack>
              {s.builds.slice(first).map((lib, i) => {
                const n = first + i + 1
                return (
                  <Token
                    key={n}
                    id={`build-${n}`}
                    from="base"
                    word={n === 1 ? 'tested' : 'not tested'}
                    {...(n > 1 && { state: 'waiting' as const })}
                  >
                    build {n} · {digest(n)} · libssl 3.0.{lib}
                  </Token>
                )
              })}
            </Place>
          </div>
        )
      }}
    </MiniScene>
  )
}

const PIN_OPTIONS = [
  { value: 'tag', label: '@v2' },
  { value: 'sha', label: `@${REVIEWED} (full SHA)` },
] as const

function PinScene({ pin, still }: { pin: ActionPin; still: boolean }) {
  const [machine] = useState(() => actionMachine(pin))
  const sim = useSim(machine)
  const s = sim.state
  return (
    <>
      <Scene still={still}>
        <div className="boxes">
          <Place name="Repository of the action" kind="store" stack>
            <Token id="reviewed">commit {REVIEWED}, reviewed</Token>
            {s.moved && <Token id="foreign">commit {FOREIGN}, unknown</Token>}
            <Token id="tag" rev={String(s.moved)}>
              tag v2 → <strong>{s.moved ? FOREIGN : REVIEWED}</strong>
            </Token>
          </Place>
          <Place name="Your workflow run" kind="process" stack empty="has not run yet">
            {s.ran !== 'none' && (
              <Token
                id="run"
                rev={sim.history.length}
                from={s.ran === 'reviewed' ? 'reviewed' : 'foreign'}
                {...(s.ran === 'reviewed'
                  ? { word: 'reviewed code' }
                  : { state: 'failed' as const, word: 'unknown code' })}
              >
                runs {s.ran === 'reviewed' ? REVIEWED : FOREIGN}
              </Token>
            )}
          </Place>
        </div>
      </Scene>
      <MiniSim<ActionState, ActionEvent>
        sim={sim}
        label="Try it"
        actions={[
          { label: 'Someone moves the tag', event: { type: 'move' } },
          { label: 'Run the workflow', event: { type: 'run' } },
        ]}
      />
    </>
  )
}

/** Learn step 4: a tag is looked up at every run, a SHA is not. */
export function CiActionPin() {
  const [pin, setPin] = useState<ActionPin>('tag')
  return (
    <VisualFrame id="ci-action-pin">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="uses: acme-tools/upload-report"
            options={PIN_OPTIONS}
            value={pin}
            onChange={setPin}
          />
          <PinScene key={pin} pin={pin} still={reducedMotion} />
        </>
      )}
    </VisualFrame>
  )
}

const DELIVERY = [
  { value: 'push', label: 'Push: CI deploys' },
  { value: 'pull', label: 'Pull: an agent deploys' },
] as const

/** Learn step 5: the cluster credential sits where the deploy starts. */
export function CiPushPull() {
  const [how, setHow] = useState<'push' | 'pull'>('push')
  const push = how === 'push'
  const credential = (
    <Token id="credential" state={push ? 'failed' : 'active'} word={push ? 'outside' : 'inside'}>
      credential for the cluster
    </Token>
  )
  return (
    <VisualFrame id="ci-push-pull">
      {({ reducedMotion }) => (
        <>
          <Choice label="Delivery" options={DELIVERY} value={how} onChange={setHow} />
          <Scene still={reducedMotion}>
            <Place name="CI" kind="process" stack>
              <Token id="ci-does" rev={how}>
                {push ? 'runs helm upgrade' : 'opens a pull request with the new tag'}
              </Token>
              {push && credential}
            </Place>
            <Place name="Git" kind="store" stack>
              <Token id="git">values/staging/geo-api.yaml</Token>
            </Place>
            <Place name="Cluster" kind="process" stack>
              <Token id="cluster-does" rev={how}>
                {push ? 'takes calls from outside' : 'Argo CD reads Git and applies it'}
              </Token>
              {!push && credential}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {push
              ? 'Whoever takes over CI holds the key to the cluster too.'
              : 'Whoever takes over CI can only open a pull request, and your review rules still apply. The cluster takes no calls from CI.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
