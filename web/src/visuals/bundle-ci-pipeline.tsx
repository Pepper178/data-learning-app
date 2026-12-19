import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  simulate,
  why,
  type Auth,
  type Event,
  type StageState,
} from './models/bundle-ci-pipeline'

const EVENTS = [
  { value: 'pr', label: 'Pull request' },
  { value: 'main', label: 'Merge to main' },
] as const

const AUTHS = [
  { value: 'oidc', label: 'OIDC federation' },
  { value: 'pat', label: 'Personal token' },
] as const

const CLASS: Record<StageState, string> = {
  passed: 'cat-1',
  failed: 'cat-4',
  skipped: 'chip--faded',
}

export default function BundleCiPipeline() {
  const [event, setEvent] = useState<Event>('pr')
  const [auth, setAuth] = useState<Auth>('oidc')
  const [broken, setBroken] = useState(false)
  const r = simulate(event, broken, auth)

  return (
    <VisualFrame id="bundle-ci-pipeline">
      {() => (
        <>
          <div className="controls">
            <Choice label="Workflow runs on" options={EVENTS} value={event} onChange={setEvent} />
            <Choice label="CI signs in with" options={AUTHS} value={auth} onChange={setAuth} />
            <Toggle label="databricks.yml has an error" pressed={broken} onChange={setBroken} />
          </div>
          <ol className="box__chips" aria-label="Workflow steps">
            {r.stages.map((s) => (
              <li key={s.name} className={`chip chip--wrap ${CLASS[s.state]}`}>
                {s.name} → {s.state}
              </li>
            ))}
          </ol>
          <p className="viz__note">{why(event, broken, auth)}.</p>
          <CodePanel
            label="GitHub Actions job (excerpt)"
            lines={code(event, auth)}
            current={auth === 'oidc' ? 4 : 3}
          />
          <div className="readouts">
            <Readout value={r.target} label="bundle target" />
            <Readout
              value={r.secret}
              label="Databricks secret in CI"
              tone={auth === 'oidc' ? 'good' : 'bad'}
            />
            <Readout value={r.outcome} label="result" tone={r.ok ? 'good' : 'bad'} />
          </div>
        </>
      )}
    </VisualFrame>
  )
}
