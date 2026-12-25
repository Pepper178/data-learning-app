import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import { code, LABEL, MACHINE, steps, target, type CiState } from './models/bundle-ci-pipeline'
import { COMMANDS, JOBS, TRUSTED, type CiJob, type Command } from './models/bundle-ci-views'
import { PredictOnce } from './predict-once'

function CiScene({ s, still }: { s: CiState; still: boolean }) {
  const all = steps(s)
  const at = (id: (typeof all)[number]) => all.indexOf(id)
  const passed = (id: (typeof all)[number]) =>
    all.includes(id) && at(id) < s.done - (s.failed ? 1 : 0)
  return (
    <Scene still={still}>
      <Place name="Runner: steps" kind="process" stack>
        {all.map((id, i) => (
          <Token
            key={id}
            id={id}
            rev={`${i < s.done}${s.failed}`}
            {...(s.failed && i === s.done - 1
              ? { state: 'failed', word: 'failed' }
              : s.failed && i >= s.done
                ? { state: 'stale', word: 'skipped' }
                : i === s.done - 1
                  ? { state: 'active', word: 'done' }
                  : i < s.done
                    ? { word: 'done' }
                    : {})}
          >
            {LABEL[id]}
          </Token>
        ))}
      </Place>
      <Place name="Credential on the runner" empty="none yet">
        {s.auth === 'pat' && <Token id="pat">a person's token, long-lived</Token>}
        {passed('token') && !passed('exchange') && (
          <Token id="oidc" from="token" state="new" word="short-lived">
            GitHub token
          </Token>
        )}
        {passed('exchange') && (
          <Token id="oauth" from="exchange" state="new" word="short-lived">
            Databricks OAuth token
          </Token>
        )}
      </Place>
      <Place name={`Databricks ${target(s)} workspace`} kind="store" empty="unchanged">
        {passed('deploy') && (
          <Token id="job" from="deploy" state="new" word={passed('run') ? 'ran' : 'deployed'}>
            job orders_daily
          </Token>
        )}
      </Place>
    </Scene>
  )
}

export default function BundleCiPipeline() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const yaml = code(s)
  return (
    <VisualFrame id="bundle-ci-pipeline">
      {({ reducedMotion }) => (
        <>
          <SimActions
            sim={sim}
            label="Trigger and sign-in"
            actions={[
              {
                label: s.event === 'pr' ? 'Switch to merge' : 'Switch to pull request',
                event: { type: 'event' },
              },
              {
                label: s.auth === 'oidc' ? 'Use a personal token' : 'Use federation',
                event: { type: 'auth' },
              },
            ]}
          />
          <SimActions
            sim={sim}
            label="Break it"
            actions={[
              { label: s.broken ? 'Fix the YAML' : 'Break the YAML', event: { type: 'break' } },
              ...(s.auth === 'oidc'
                ? [
                    {
                      label: s.idToken ? 'Remove id-token' : 'Restore id-token',
                      event: { type: 'permission' as const },
                    },
                    {
                      label: s.trusted ? 'Run in a fork' : 'Run in our repo',
                      event: { type: 'fork' as const },
                    },
                  ]
                : [
                    {
                      label: s.owner ? 'Token owner leaves' : 'Token owner returns',
                      event: { type: 'leave' as const },
                    },
                  ]),
            ]}
          />
          <SimColumns
            side={<CodePanel label="Workflow job" lines={yaml.lines} current={yaml.current} />}
          >
            <CiScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: which commands touch the workspace. */
export function CommandEffects() {
  const [id, setId] = useState<Command>('validate')
  const c = COMMANDS[id]
  return (
    <VisualFrame id="ci-command-effects">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="databricks bundle"
            options={(Object.keys(COMMANDS) as Command[]).map((value) => ({
              value,
              label: COMMANDS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <Scene still={reducedMotion}>
            <Place name="Workspace resources" kind="store">
              <Token
                id="ws"
                rev={id}
                {...(c.changes ? { state: 'failed', word: 'removed' } : { word: 'not changed' })}
              >
                deployed job
              </Token>
            </Place>
          </Scene>
          <Say>
            bundle {c.label}: {c.does}.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: the same command goes where the variable says. */
export function TargetFromEvent() {
  const [event, setEvent] = useState<'dev' | 'prod'>('dev')
  return (
    <VisualFrame id="ci-target-variable">
      {() => (
        <>
          <Choice
            label="Workflow started by"
            options={[
              { value: 'dev', label: 'Pull request' },
              { value: 'prod', label: 'Merge to main' },
            ]}
            value={event}
            onChange={setEvent}
          />
          <CodePanel
            label="Workflow"
            lines={[
              'env:',
              `  DATABRICKS_BUNDLE_TARGET: ${event}`,
              'steps:',
              '- run: databricks bundle validate',
            ]}
            current={1}
          />
          <Say>The command has no -t, so it uses {event}. One file of steps serves both.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: the federation policy decides who gets a token. */
export function FederationPolicy() {
  const [id, setId] = useState<CiJob>('env')
  const ok = JOBS[id].sub === TRUSTED
  return (
    <VisualFrame id="ci-federation-policy">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Job from"
            options={(Object.keys(JOBS) as CiJob[]).map((value) => ({
              value,
              label: JOBS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <CodePanel
            label="The policy trusts, and the token says"
            lines={[
              'repo:acme/orders:',
              '  environment:prod',
              ...JOBS[id].sub.split(/(?<=orders):/),
            ]}
          />
          <Scene still={reducedMotion}>
            <Place name="Databricks" kind="process">
              <Token
                id="answer"
                rev={id}
                state={ok ? 'new' : 'failed'}
                word={ok ? 'token given' : 'refused'}
              >
                OAuth token for the principal
              </Token>
            </Place>
          </Scene>
          <Say>
            The two must match exactly. Newer GitHub repositories also carry numeric IDs in this
            text.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
