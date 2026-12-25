import { useState } from 'react'

import { Say } from './dbx-parts'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  MERGE,
  SWITCH,
  type MergeEvent,
  type MergeState,
  type SwitchEvent,
  type SwitchState,
} from './models/git-folder-views'

/** Learn step 1: what of a source-format notebook reaches Git. */
export function NotebookInGit() {
  const [cell, setCell] = useState<'code' | 'output'>('code')
  return (
    <VisualFrame id="git-notebook-parts">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Part of report.py"
            options={[
              { value: 'code', label: 'Cell code' },
              { value: 'output', label: 'Cell output' },
            ]}
            value={cell}
            onChange={setCell}
          />
          <Scene still={reducedMotion}>
            <Place name="Git folder in the workspace" kind="process">
              <Token id="part">
                {cell === 'code' ? 'SELECT * FROM salaries' : '40 salary rows'}
              </Token>
            </Place>
            <Place name="Commit" kind="store" empty="not included">
              {cell === 'code' && (
                <Token id="committed" from="part" state="new" word="committed">
                  SELECT * FROM salaries
                </Token>
              )}
            </Place>
          </Scene>
          <Say>
            {cell === 'code'
              ? 'The .py source file holds the code, so the commit does too.'
              : 'A source-format notebook is committed without outputs, so the rows stay out of Git.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: switching branches changes the files in the folder. */
export function SwitchBranch() {
  const sim = useSim(SWITCH)
  const { branch } = sim.state
  return (
    <VisualFrame id="git-switch-files">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Files in the folder" kind="store" stack word={`on ${branch}`}>
                <Token id="report">report.py</Token>
                {branch !== 'main' && (
                  <Token id="clean" state="new" word="only here">
                    clean_dates.py
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<SwitchState, SwitchEvent>
            sim={sim}
            label="Branch menu"
            actions={[
              { label: 'Switch to main', event: { type: 'switch', to: 'main' } },
              { label: 'Switch back', event: { type: 'switch', to: 'feature/dates' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a merge on the provider does not change the folder until Pull. */
export function MergeThenPull() {
  const sim = useSim(MERGE)
  const { merged, pulled } = sim.state
  return (
    <VisualFrame id="git-merge-pull">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="main on the Git provider" kind="store">
                <Token
                  id="remote"
                  rev={String(merged)}
                  {...(merged && { state: 'new', word: 'merged' })}
                >
                  report.py, {merged ? 'new version' : 'old version'}
                </Token>
              </Place>
              <Place name="Your Git folder on main" kind="process">
                <Token
                  id="local"
                  rev={String(pulled)}
                  from="remote"
                  {...(merged && !pulled
                    ? { state: 'stale', word: 'behind' }
                    : pulled
                      ? { state: 'new', word: 'pulled' }
                      : {})}
                >
                  report.py, {pulled ? 'new version' : 'old version'}
                </Token>
              </Place>
            </Scene>
          </div>
          <MiniSim<MergeState, MergeEvent>
            sim={sim}
            label="Act"
            actions={[
              { label: 'Merge the pull request', event: { type: 'merge' } },
              { label: 'Pull', event: { type: 'pull' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}
