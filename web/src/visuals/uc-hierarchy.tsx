import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { Place, Scene, Token } from './kit/Scene'
import { SimActions, SimPlayer } from './kit/SimControls'
import { useSim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'

import {
  full,
  hasSchema,
  MACHINE,
  NAMES,
  TREE,
  type Catalog,
  type NameState,
  type Schema,
} from './models/uc-hierarchy'
import { GROUPS, PARTS, type GroupEvent, type GroupState } from './models/uc-hierarchy-views'
import { PredictOnce } from './predict-once'

/** The object tree. The learner opens it by hand; the lookup opens its own path. */
function Tree({ s }: { s: NameState }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['main']))
  const [c, sc, t] = full(s)
  const path = s.at >= 4 ? `${c}.${sc}.${t}` : s.at === 3 ? `${c}.${sc}` : s.at === 2 ? c : ''
  const onPath = (name: string) => path === name || path.startsWith(`${name}.`)
  const node = (name: string, label: string, kind: string) => {
    const expanded = open.has(name) || onPath(name)
    return (
      <button
        type="button"
        className={`uc-tree__node${onPath(name) ? ' is-on' : ''}`}
        aria-expanded={expanded}
        onClick={() => {
          const next = new Set(open)
          if (next.has(name)) next.delete(name)
          else next.add(name)
          setOpen(next)
        }}
      >
        <span aria-hidden="true">{expanded ? '▾ ' : '▸ '}</span>
        {kind} {label}
        {onPath(name) && <span className="state-word"> ▶ looked up</span>}
      </button>
    )
  }
  const isOpen = (name: string) => open.has(name) || onPath(name)
  return (
    <div className="uc-tree">
      <p className="uc-tree__root">metastore</p>
      <ul>
        {(Object.keys(TREE) as Catalog[]).map((catalog) => (
          <li key={catalog}>
            {node(catalog, catalog, 'catalog')}
            {isOpen(catalog) && (
              <ul>
                {Object.entries<readonly (readonly [string, string])[]>(TREE[catalog]).map(
                  ([schema, objects]) => {
                    const id = `${catalog}.${schema}`
                    return (
                      <li key={schema}>
                        {node(id, schema, 'schema')}
                        {isOpen(id) && (
                          <ul>
                            {objects.length === 0 && <li className="uc-tree__leaf">no objects</li>}
                            {objects.map(([name, kind]) => (
                              <li
                                key={name}
                                className={`uc-tree__leaf${path === `${id}.${name}` && s.found ? ' is-on' : ''}`}
                              >
                                {kind} {name}
                                {path === `${id}.${name}` && s.found && (
                                  <span className="state-word"> ▶ read</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  },
                )}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function UcHierarchy() {
  const sim = useSim(MACHINE)
  const { s } = sim.state
  const [c, sc, t] = full(s)
  return (
    <VisualFrame id="uc-hierarchy">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Name in the query"
              options={NAMES.map((value) => ({ value, label: value }))}
              value={s.name}
              onChange={(name) => sim.send({ type: 'name', name })}
            />
          </div>
          <SimActions
            sim={sim}
            label="Session"
            actions={[
              { label: 'USE CATALOG main', event: { type: 'catalog', catalog: 'main' } },
              { label: 'USE CATALOG dev', event: { type: 'catalog', catalog: 'dev' } },
              ...(['sales', 'hr', 'default'] as Schema[]).map((schema) => ({
                label: `USE SCHEMA ${schema}`,
                event: { type: 'schema' as const, schema },
                when: hasSchema(s.catalog, schema),
              })),
            ]}
          />
          <CodePanel
            label="This session"
            lines={[
              `-- current catalog: ${s.catalog}`,
              `-- current schema:  ${s.schema}`,
              `SELECT * FROM ${s.name};`,
            ]}
            current={2}
          />
          <Scene still={reducedMotion}>
            <Place name="Full name" kind="process">
              {s.at === 0 ? (
                <span className="box__empty">not built yet</span>
              ) : (
                <Token
                  id="full"
                  rev={`${c}.${sc}.${t}${s.found}`}
                  {...(s.found === false
                    ? { state: 'failed', word: 'not found' }
                    : { state: 'active', word: s.found ? 'found' : 'looking' })}
                >
                  {c}.{sc}.{t}
                </Token>
              )}
            </Place>
          </Scene>
          <Tree s={s} />
          <SimPlayer sim={sim} />
          <PredictOnce sim={sim} />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the same levels in a file path. */
export function VolumePathParts() {
  const [part, setPart] = useState('main')
  return (
    <VisualFrame id="uc-volume-path">
      {() => (
        <>
          <p className="viz__note">
            <code>/Volumes/main/sales/landing/a.csv</code>
          </p>
          <Choice
            label="Part"
            options={PARTS.map(([value]) => ({ value, label: value }))}
            value={part}
            onChange={setPart}
          />
          <Say>{PARTS.find(([name]) => name === part)?.[1]}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: a grant to a group follows its members. */
export function GroupMembers() {
  const sim = useSim(GROUPS)
  const { ben, lan } = sim.state
  return (
    <VisualFrame id="uc-group-members">
      {({ reducedMotion }) => (
        <>
          <div className="scene-small">
            <Scene still={reducedMotion}>
              <Place name="Group finance: SELECT" kind="store" stack empty="no members">
                {lan && (
                  <Token id="lan" state="active" word="can read">
                    Lan
                  </Token>
                )}
                {ben && (
                  <Token id="ben" state="active" word="can read">
                    Ben
                  </Token>
                )}
              </Place>
              <Place name="Not in the group" stack empty="nobody">
                {!lan && (
                  <Token id="lan" state="failed" word="no access">
                    Lan
                  </Token>
                )}
                {!ben && (
                  <Token id="ben" state="failed" word="no access">
                    Ben
                  </Token>
                )}
              </Place>
            </Scene>
          </div>
          <MiniSim<GroupState, GroupEvent>
            sim={sim}
            label="Admin"
            actions={[
              { label: 'Add Ben to finance', event: { type: 'join' } },
              { label: 'Remove Lan', event: { type: 'leave' } },
            ]}
          />
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: which workspaces reach a catalog. */
export function CatalogBinding() {
  const [bound, setBound] = useState<'all' | 'prod'>('all')
  return (
    <VisualFrame id="uc-catalog-binding">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Catalog prod is open to"
            options={[
              { value: 'all', label: 'All workspaces' },
              { value: 'prod', label: 'Only ws-prod' },
            ]}
            value={bound}
            onChange={setBound}
          />
          <Scene still={reducedMotion}>
            {['ws-prod', 'ws-dev'].map((ws) => {
              const reaches = bound === 'all' || ws === 'ws-prod'
              return (
                <Place key={ws} name={`Workspace ${ws}`} kind="process">
                  <Token
                    id={ws}
                    rev={bound}
                    {...(reaches
                      ? { state: 'active', word: 'reachable' }
                      : { state: 'failed', word: 'not reachable' })}
                  >
                    catalog prod
                  </Token>
                </Place>
              )
            })}
          </Scene>
          <Say>
            {bound === 'all'
              ? 'Every attached workspace can use it. Each user still needs grants.'
              : 'From ws-dev nobody can use prod, whatever grants they hold.'}
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
