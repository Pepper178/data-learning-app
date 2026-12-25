import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { jobName, MACHINE, plan, tracked, type BundleState } from './models/bundle-deploy-state'
import { MAPPINGS, MODE_CASES, type Mapping, type ModeCase } from './models/bundle-views'
import { PredictOnce } from './predict-once'

function BundleScene({ s, still }: { s: BundleState; still: boolean }) {
  const p = plan(s)
  const state = tracked(s)
  return (
    <Scene still={still}>
      <Place name={`databricks.yml: ${s.name}`} stack empty="no resources">
        {s.yaml.map((r) => (
          <Token
            key={r.key}
            id={`yaml-${r.key}`}
            rev={r.rev}
            {...(p.create.includes(r.key)
              ? { state: 'new', word: 'not deployed' }
              : p.update.includes(r.key)
                ? { state: 'new', word: 'changed' }
                : {})}
          >
            job {r.key}, v{r.rev}
          </Token>
        ))}
      </Place>
      <Place name={`State of ${s.name}, ${s.target}`} kind="store" stack empty="nothing deployed">
        {state.map((j) => (
          <Token
            key={j.id}
            id={`state-${j.id}`}
            from={`yaml-${j.key}`}
            {...(p.remove.includes(j) && { state: 'stale', word: 'not in YAML' })}
          >
            {j.key} → {j.id}
          </Token>
        ))}
      </Place>
      <Place name="Jobs in the workspace" kind="store" stack empty="no jobs">
        {s.jobs.map((j) => (
          <Token
            key={j.id}
            id={`job-${j.id}`}
            rev={j.rev}
            from={`yaml-${j.key}`}
            {...(!state.includes(j) && { state: 'stale', word: 'not in this state' })}
          >
            {j.id} {jobName(j)}, v{j.rev}
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function BundleDeployState() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="bundle-deploy-state">
      {({ reducedMotion }) => (
        <>
          <SimColumns
            side={
              <CodePanel
                label="Commands"
                lines={[
                  `databricks bundle deploy -t ${s.target}`,
                  `databricks bundle destroy -t ${s.target}`,
                ]}
                current={sim.event?.type === 'destroy' ? 1 : 0}
              />
            }
          >
            <BundleScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
            <SimActions
              sim={sim}
              label="Edit the YAML"
              actions={[
                { label: 'Change the first job', event: { type: 'edit' } },
                {
                  label: s.yaml.some((r) => r.key === 'report')
                    ? 'Delete job report'
                    : 'Add job report',
                  event: { type: 'report' },
                },
                { label: 'Rename the job key', event: { type: 'rename' } },
                { label: 'Change bundle.name', event: { type: 'name' } },
              ]}
            />
            <SimActions
              sim={sim}
              label="CLI"
              actions={[
                { label: 'bundle deploy', event: { type: 'deploy' } },
                {
                  label: s.target === 'dev' ? 'Switch to -t prod' : 'Switch to -t dev',
                  event: { type: 'target' },
                },
                { label: 'bundle destroy', event: { type: 'destroy' } },
              ]}
            />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: a definition in Git becomes a workspace object. */
export function ResourceKinds() {
  const [id, setId] = useState<Mapping>('jobs')
  return (
    <VisualFrame id="bundle-resource-kinds">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Resource"
            options={(Object.keys(MAPPINGS) as Mapping[]).map((value) => ({ value, label: value }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            <Place name="In Git">
              <Token id="yaml">{MAPPINGS[id].line}</Token>
            </Place>
            <Place name="After bundle deploy" kind="store">
              <Token id="made" rev={id} from="yaml" state="new" word="created">
                {MAPPINGS[id].becomes}
              </Token>
            </Place>
          </Scene>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: where the files land by default. */
export function BundlePaths() {
  const [who, setWho] = useState<'ana' | 'ben'>('ana')
  const [target, setTarget] = useState<'dev' | 'test'>('dev')
  return (
    <VisualFrame id="bundle-root-path">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Deployed by"
              options={[
                { value: 'ana', label: 'ana' },
                { value: 'ben', label: 'ben' },
              ]}
              value={who}
              onChange={setWho}
            />
            <Choice
              label="Target"
              options={[
                { value: 'dev', label: 'dev' },
                { value: 'test', label: 'test' },
              ]}
              value={target}
              onChange={setTarget}
            />
          </div>
          <CodePanel
            label="Files of the bundle orders"
            lines={[`/Workspace/Users/`, `  ${who}@example.com/`, `  .bundle/orders/${target}`]}
          />
          <Say>One folder per person and target, so these deploys do not overwrite each other.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: what production mode checks. */
export function ProdChecks() {
  const [id, setId] = useState<ModeCase>('branch')
  const c = MODE_CASES[id]
  return (
    <VisualFrame id="bundle-prod-checks">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Case"
            options={(Object.keys(MODE_CASES) as ModeCase[]).map((value) => ({
              value,
              label: MODE_CASES[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            <Place name="deploy -t prod, mode: production" kind="process">
              <Token
                id="result"
                rev={id}
                state={c.prod === 'refused' ? 'failed' : 'active'}
                word={c.prod}
              >
                {c.setup}
              </Token>
            </Place>
          </Scene>
          <Say>{c.why}</Say>
        </>
      )}
    </VisualFrame>
  )
}
