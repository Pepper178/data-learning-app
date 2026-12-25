import { useState } from 'react'

import { MiniScene } from './gitops-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { builds, code, type Env } from './models/kustomize-overlays'
import {
  buildTag,
  built,
  CONFIG,
  ENTRIES,
  hits,
  OBJECTS,
  PROMOTION,
  swapped,
  TARGETS,
  version,
  type ConfigEvent,
  type ConfigState,
  type EntryId,
  type PromotionEvent,
  type PromotionState,
  type TargetId,
} from './models/kustomize-views'

const ENVS = [
  { value: 'dev', label: 'overlays/dev' },
  { value: 'prod', label: 'overlays/prod' },
] as const

export default function KustomizeOverlays() {
  const [env, setEnv] = useState<Env>('prod')
  const [generator, setGenerator] = useState(true)
  const [step, setStep] = useState(0)
  const settings = { env, generator }
  const all = builds(settings)
  const at = Math.min(step, all.length - 1)
  const b = all[at] ?? all[0]
  if (!b) return null
  const done = at === all.length - 1

  return (
    <VisualFrame id="kustomize-overlays">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Build"
              options={ENVS}
              value={env}
              onChange={(v) => {
                setEnv(v)
                setStep(0)
              }}
            />
            <Toggle
              label="configMapGenerator"
              pressed={generator}
              onChange={(v) => {
                setGenerator(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={all.map((x) => `${x.name}: ${x.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ul className="box__chips" aria-label="Rendered output after this step">
            <li className="chip chip--wrap">replicas: {b.replicas}</li>
            <li className="chip chip--wrap">image: {b.image}</li>
            <li className="chip chip--wrap">config: {b.config}</li>
          </ul>
          <CodePanel
            label={`overlays/${env}/kustomization.yaml`}
            lines={code(settings, done)}
            current={b.line}
          />
          <div className="readouts">
            <Readout
              value={done ? (generator ? 'yes' : 'no') : '…'}
              label="running pods see the new LOG_LEVEL"
              tone={done ? (generator ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: an edit of the base lands in every environment. */
export function KustomizeSharedBase() {
  const [limit, setLimit] = useState(false)
  const [stagingReplicas, setStagingReplicas] = useState(1)
  return (
    <VisualFrame id="kustomize-shared-base">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="base: add a memory limit" pressed={limit} onChange={setLimit} />
            <Slider
              label="overlays/staging: replicas"
              min={1}
              max={3}
              value={stagingReplicas}
              onChange={setStagingReplicas}
            />
          </div>
          <Scene still={reducedMotion}>
            <Place name="base/deployment.yaml" kind="store" stack>
              <Token id="base" rev={String(limit)}>
                geo-api · {limit ? 'limit 256Mi' : 'no limit'}
              </Token>
            </Place>
            <div className="boxes">
              {built({ limit, stagingReplicas }).map((b) => (
                <Place key={b.env} name={`Built for ${b.env}`} stack>
                  <Token id={`${b.env}-memory`} rev={b.memory} from="base" word="from the base">
                    {b.memory}
                  </Token>
                  <Token id={`${b.env}-replicas`} rev={b.replicas} word="from the overlay">
                    replicas {b.replicas}
                  </Token>
                </Place>
              ))}
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {limit
              ? 'One edit in the base, and both environments have the limit.'
              : 'Neither environment has a limit yet.'}{' '}
            The replicas of staging live in its overlay, so prod keeps its 4.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const TARGET_OPTIONS = (Object.keys(TARGETS) as TargetId[]).map((value) => ({
  value,
  label: TARGETS[value].label,
}))

/** Learn step 2: the target decides which objects a patch changes. */
export function KustomizePatchTarget() {
  const [id, setId] = useState<TargetId>('one')
  const { target } = TARGETS[id]
  const n = OBJECTS.filter((o) => hits(target, o)).length
  return (
    <VisualFrame id="kustomize-patch-target">
      {({ reducedMotion }) => (
        <>
          <Choice label="target" options={TARGET_OPTIONS} value={id} onChange={setId} />
          <Scene still={reducedMotion}>
            <Place name="Objects from the base" stack>
              {OBJECTS.map((o) => {
                const hit = hits(target, o)
                return (
                  <Token
                    key={`${o.kind} ${o.name}`}
                    id={`${o.kind} ${o.name}`}
                    rev={String(hit)}
                    {...(hit
                      ? { state: 'active' as const, word: 'label team: geo added' }
                      : { word: 'not changed' })}
                  >
                    {o.kind} {o.name}
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            The patch changes {n} {n === 1 ? 'object' : 'objects'}. Every field of the target must
            match, and a field that you leave out matches everything.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const ENTRY_OPTIONS = (Object.keys(ENTRIES) as EntryId[]).map((value) => ({
  value,
  label: ENTRIES[value].label,
}))

/** Learn step 3: one line changes an image wherever it is used. */
export function KustomizeImageSwap() {
  const [id, setId] = useState<EntryId>('tag')
  const entry = ENTRIES[id]
  return (
    <VisualFrame id="kustomize-image-swap">
      {({ reducedMotion }) => (
        <>
          <Choice label="Entry in images" options={ENTRY_OPTIONS} value={id} onChange={setId} />
          <CodePanel
            label="overlays/prod/kustomization.yaml"
            lines={['images:', `  - name: ${entry.name}`, `    ${entry.line}`]}
          />
          <Scene still={reducedMotion}>
            <Place name="Images in the built Deployment" stack>
              {swapped(id).map((i) => (
                <Token
                  key={i.where}
                  id={i.where}
                  rev={i.image}
                  {...(i.hit
                    ? { state: 'active' as const, word: 'changed' }
                    : { word: 'as in the base' })}
                >
                  {i.where}: <strong>{i.image}</strong>
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {id === 'other'
              ? 'Only the log-shipper container uses this image.'
              : 'geo-api is used twice, and both places change together.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: new data, new name, new pods. */
export function KustomizeConfigHash() {
  return (
    <MiniScene<ConfigState, ConfigEvent>
      id="kustomize-config-hash"
      machine={CONFIG}
      label="Try it"
      actions={(s) => [
        { label: `Set CACHE_MIN=${version(s.wanted + 1).value}`, event: { type: 'change' } },
        { label: `Set CACHE_MIN=${version(s.wanted + 2).value}`, event: { type: 'back' } },
        { label: 'Rollout finishes', event: { type: 'roll' } },
      ]}
    >
      {(s) => (
        <>
          <Place name="Built by Kustomize" stack>
            <Token id="config" rev={s.wanted}>
              ConfigMap geo-config-<strong>{version(s.wanted).hash}</strong>
            </Token>
            <Token id="deployment" rev={s.wanted} from="config">
              Deployment uses geo-config-<strong>{version(s.wanted).hash}</strong>
            </Token>
          </Place>
          <Place
            name="Running pods"
            kind="process"
            stack
            {...(s.wanted !== s.pods && { state: 'waiting' as const, word: 'being replaced' })}
          >
            <Token id="pods" rev={s.pods} from="deployment">
              CACHE_MIN=<strong>{version(s.pods).value}</strong> · geo-config-
              {version(s.pods).hash}
            </Token>
          </Place>
        </>
      )}
    </MiniScene>
  )
}

/** Learn step 5: a promotion copies one tag to the next folder. */
export function KustomizePromotion() {
  return (
    <MiniScene<PromotionState, PromotionEvent>
      id="kustomize-promotion"
      machine={PROMOTION}
      label="Pull requests"
      actions={() => [
        { label: 'New build in dev', event: { type: 'build' } },
        { label: 'Promote dev to staging', event: { type: 'staging' } },
        { label: 'Promote staging to prod', event: { type: 'prod' } },
      ]}
    >
      {(s) => (
        <Place name="Branch main" kind="store" stack>
          {(['dev', 'staging', 'prod'] as const).map((env, i, all) => {
            const from = all[i - 1]
            const behind = from !== undefined && s[env] !== s[from]
            return (
              <Token
                key={env}
                id={env}
                rev={s[env]}
                {...(from !== undefined && { from })}
                {...(behind && { state: 'waiting' as const, word: `behind ${from}` })}
              >
                overlays/{env} · newTag: <strong>{buildTag(s[env])}</strong>
              </Token>
            )
          })}
        </Place>
      )}
    </MiniScene>
  )
}
