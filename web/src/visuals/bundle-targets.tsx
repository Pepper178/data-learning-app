import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Toggle } from './kit/controls'
import { VisualFrame } from './kit/VisualFrame'

import { CODE, command, deployed, focusLine, why, type Target } from './models/bundle-targets'

const TARGETS = [
  { value: 'dev', label: 'dev' },
  { value: 'test', label: 'test' },
  { value: 'prod', label: 'prod' },
] as const

export default function BundleTargets() {
  const [target, setTarget] = useState<Target>('dev')
  const [cliVar, setCliVar] = useState(false)
  const d = deployed(target, cliVar)

  return (
    <VisualFrame id="bundle-targets">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="Deploy to target"
              options={TARGETS}
              value={target}
              onChange={setTarget}
            />
            <Toggle label="Add --var catalog=sandbox" pressed={cliVar} onChange={setCliVar} />
          </div>
          <p className="viz__note">
            <code>{command(target, cliVar)}</code>
          </p>
          <p className="viz__note">{why(target, cliVar)}.</p>
          <CodePanel label="databricks.yml" lines={CODE} current={focusLine(target)} />
          <div className="readouts">
            <Readout value={d.name} label="job name" />
            <Readout
              value={d.schedule}
              label="schedule"
              tone={d.schedule === 'paused' ? 'neutral' : 'good'}
            />
            <Readout value={d.catalog} label="catalog variable" />
            <Readout value={d.runsAs} label="job runs as" />
          </div>
          <p className="viz__note">Files go to {d.folder}.</p>
        </>
      )}
    </VisualFrame>
  )
}
