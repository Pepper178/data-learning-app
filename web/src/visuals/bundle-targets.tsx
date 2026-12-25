import { useState } from 'react'

import { Rows, Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  code,
  held,
  isSet,
  MACHINE,
  merged,
  PLACES,
  YAML,
  type Target,
  type VarState,
} from './models/bundle-targets'
import { tasks, WAREHOUSE } from './models/bundle-variable-views'
import { PredictOnce } from './predict-once'

function PrecedenceScene({ s, still }: { s: VarState; still: boolean }) {
  return (
    <Scene still={still}>
      <Place name="Places, searched from the top" stack>
        {PLACES.map((p, i) => {
          const value = held(s, p.id)
          const looked = i < s.looked
          const won = looked && i === s.looked - 1 && s.value !== null
          return (
            <Token
              key={p.id}
              id={p.id}
              rev={`${value}${looked}`}
              {...(won
                ? { state: 'active', word: 'wins' }
                : looked
                  ? { state: 'stale', word: 'empty' }
                  : {})}
            >
              {i + 1}. {p.name}: {value ?? 'not set'}
            </Token>
          )
        })}
      </Place>
      <Place name={`Job deployed to ${s.target}`} kind="store" stack>
        {merged(s).map((f) => (
          <Token key={f.field} id={`job-${f.field}`} rev={f.value}>
            {f.field}: {f.value} ({f.from})
          </Token>
        ))}
      </Place>
    </Scene>
  )
}

export default function BundleTargets() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  return (
    <VisualFrame id="bundle-targets">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Deploy to target"
              options={[
                { value: 'dev', label: 'dev' },
                { value: 'test', label: 'test' },
                { value: 'prod', label: 'prod' },
              ]}
              value={s.target}
              onChange={(target: Target) => sim.send({ type: 'target', target })}
            />
          </div>
          <SimActions
            sim={sim}
            label="Values"
            actions={[
              {
                label: s.set.cli ? 'Remove --var' : 'Set --var',
                event: { type: 'set', place: 'cli' },
              },
              {
                label: s.set.env ? 'Remove BUNDLE_VAR_catalog' : 'Set BUNDLE_VAR_catalog',
                event: { type: 'set', place: 'env' },
              },
              {
                label: `${isSet(s, 'file') ? 'Remove' : 'Add'} overrides file`,
                event: { type: 'set', place: 'file' },
              },
            ]}
          />
          <SimColumns
            side={
              <>
                <CodePanel label="Command" lines={code(s)} />
                <CodePanel label="databricks.yml" lines={YAML} />
              </>
            }
          >
            <PrecedenceScene s={s} still={reducedMotion} />
            <SimPlayer sim={sim} />
            <PredictOnce sim={sim} />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}

const TWO = [
  { value: 'dev', label: 'dev' },
  { value: 'prod', label: 'prod' },
] as const

/** Learn step 1: built-in substitutions are filled in at deploy time. */
export function Substitutions() {
  const [target, setTarget] = useState<'dev' | 'prod'>('dev')
  return (
    <VisualFrame id="bundle-substitutions">
      {() => (
        <>
          <Choice label="deploy -t" options={TWO} value={target} onChange={setTarget} />
          <CodePanel label="In the YAML" lines={['name: report_${bundle.target}']} />
          <CodePanel label="In the workspace" lines={[`name: report_${target}`]} />
          <Say>No variable was declared: bundle.target is built in.</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: tasks merge by task_key. */
export function TaskMerge() {
  const [target, setTarget] = useState<'dev' | 'prod'>('prod')
  return (
    <VisualFrame id="bundle-task-merge">
      {() => (
        <>
          <Choice label="Target" options={TWO} value={target} onChange={setTarget} />
          <Rows
            head={['task_key', 'cluster', 'from']}
            rows={tasks(target).map((t) => [t.key, t.setting, t.from])}
          />
          <Say>
            {target === 'prod'
              ? 'prod names task load and sets only its cluster size. Matched by task_key, the target value wins.'
              : 'dev overrides nothing, so both tasks are exactly the shared ones.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: a lookup finds the ID in each workspace. */
export function WarehouseLookup() {
  const [target, setTarget] = useState<'dev' | 'prod'>('dev')
  return (
    <VisualFrame id="bundle-lookup">
      {({ reducedMotion }) => (
        <>
          <Choice label="Workspace" options={TWO} value={target} onChange={setTarget} />
          <Scene still={reducedMotion}>
            <Place name="YAML, same everywhere">
              <Token id="name">lookup warehouse: Shared SQL</Token>
            </Place>
            <Place name={`${target} workspace`} kind="store">
              <Token id="id" rev={target} from="name" state="new" word="found">
                warehouse_id = {WAREHOUSE[target]}
              </Token>
            </Place>
          </Scene>
          <Say>The deploy fails if no warehouse, or more than one, has that name.</Say>
        </>
      )}
    </VisualFrame>
  )
}
