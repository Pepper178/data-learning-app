import { useState } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { StepPlayer } from './kit/StepPlayer'
import { VisualFrame } from './kit/VisualFrame'

import { code, layers, type DevEdit } from './models/helm-values-layers'
import {
  CHART,
  CHART_PATH,
  gates,
  LAYERS,
  logLevel,
  lookUp,
  merge,
  MISTAKES,
  NEW_KEY,
  OLD_KEY,
  render,
  REPO_FILES,
  TEMPLATE,
  yaml,
  type Layer,
  type Mistake,
} from './models/helm-views'

/** The template lines with a hole. */
const HOLES = TEMPLATE.flatMap((line, i) => (line.includes('{{') ? [i] : []))

const EDITS = [
  { value: 'tag', label: 'image.tag' },
  { value: 'typo', label: 'image.tags (typo)' },
  { value: 'list', label: 'env list' },
] as const

export default function HelmValuesLayers() {
  const [edit, setEdit] = useState<DevEdit>('tag')
  const [reversed, setReversed] = useState(false)
  const [step, setStep] = useState(0)
  const settings = { edit, reversed }
  const all = layers(settings)
  const at = Math.min(step, all.length - 1)
  const layer = all[at] ?? all[0]
  if (!layer) return null
  const now = layer.rendered
  const done = at === all.length - 1

  return (
    <VisualFrame id="helm-values-layers">
      {() => (
        <>
          <div className="controls">
            <Choice
              label="The dev file sets"
              options={EDITS}
              value={edit}
              onChange={(v) => {
                setEdit(v)
                setStep(0)
              }}
            />
            <Toggle
              label="dev file listed first"
              pressed={reversed}
              onChange={(v) => {
                setReversed(v)
                setStep(0)
              }}
            />
          </div>
          <StepPlayer
            captions={all.map((l) => `${l.name}: ${l.why}.`)}
            step={at}
            onStep={setStep}
          />
          <ul className="box__chips" aria-label="Values after this layer">
            <li className="chip chip--wrap">image.tag: {now.tag}</li>
            <li className="chip chip--wrap">memory request: {now.memory}</li>
            <li className="chip chip--wrap">env: {now.env.join(', ')}</li>
          </ul>
          <CodePanel
            label="Application and dev values"
            lines={code(settings)}
            current={layer.line}
          />
          <div className="readouts">
            <Readout
              value={done ? now.tag : '…'}
              label="image tag that ships"
              tone={done ? (now.tag === '9f3c2e1' ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? now.memory : '…'}
              label="memory request that ships"
              tone={done ? (now.memory === '1Gi' ? 'good' : 'bad') : 'neutral'}
            />
            <Readout
              value={done ? String(now.env.length) : '…'}
              label="env variables that ship"
              tone={done ? (now.env.length === 2 ? 'good' : 'bad') : 'neutral'}
            />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

// ---------- Small views for the Learn steps ----------

/** Learn step 1: values fill the holes of the template. */
export function HelmRenderHoles() {
  const [replicas, setReplicas] = useState(2)
  const [tag, setTag] = useState('2.3.0')
  const values = { replicas, tag }
  return (
    <VisualFrame id="helm-render-holes">
      {() => (
        <>
          <div className="controls">
            <Slider
              label="values.yaml: replicas"
              min={1}
              max={5}
              value={replicas}
              onChange={setReplicas}
            />
            <Choice
              label="values.yaml: tag"
              options={[
                { value: '2.3.0', label: '2.3.0' },
                { value: '2.4.0', label: '2.4.0' },
              ]}
              value={tag}
              onChange={setTag}
            />
          </div>
          <CodePanel label="Template, never edited" lines={TEMPLATE} current={HOLES} />
          <CodePanel label="Rendered manifest" lines={render(values)} current={HOLES} />
          <p className="viz__note" aria-live="polite">
            Rendered with {replicas} {replicas === 1 ? 'replica' : 'replicas'} and tag {tag}. The
            template is the same for every value.
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const LAYER_OPTIONS = (Object.keys(LAYERS) as Layer[]).map((value) => ({
  value,
  label: LAYERS[value].label,
}))

/** Learn step 2: a map, a list and null in the later file. */
export function HelmMergeRules() {
  const [layer, setLayer] = useState<Layer>('map')
  const { values, why } = LAYERS[layer]
  return (
    <VisualFrame id="helm-merge-rules">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The staging file sets"
            options={LAYER_OPTIONS}
            value={layer}
            onChange={setLayer}
          />
          <Scene still={reducedMotion}>
            <Place name="Chart defaults" stack>
              {yaml(CHART).map((line) => (
                <Token key={line} id={`chart ${line}`}>
                  {line}
                </Token>
              ))}
            </Place>
            <Place name="Staging file, on top" stack>
              {yaml(values).map((line) => (
                <Token key={layer} id="staging" rev={line} state="active" word="wins">
                  {line}
                </Token>
              ))}
            </Place>
            <Place name="Result" stack>
              {Object.entries(merge(CHART, values)).map(([key, value]) => (
                <Token
                  key={key}
                  id={`result ${key}`}
                  rev={JSON.stringify(value)}
                  from="staging"
                  {...(key in values && { state: 'new' as const, word: 'changed' })}
                >
                  {yaml({ [key]: value })[0]}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {why}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const MISTAKE_OPTIONS = (Object.keys(MISTAKES) as Mistake[]).map((value) => ({
  value,
  label: MISTAKES[value],
}))

/** Learn step 3: each gate sees another kind of mistake. */
export function HelmGateCatches() {
  const [mistake, setMistake] = useState<Mistake>('type')
  const found = gates(mistake)
  const stop = found.find((g) => g.result === 'stops it')
  return (
    <VisualFrame id="helm-gate-catches">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="The mistake in the pull request"
            options={MISTAKE_OPTIONS}
            value={mistake}
            onChange={setMistake}
          />
          <Scene still={reducedMotion}>
            <Place name="Before the merge" stack>
              {found.map((g) => (
                <Token
                  key={g.name}
                  id={g.name}
                  rev={g.result}
                  word={g.result}
                  {...(g.result === 'stops it'
                    ? { state: 'active' as const }
                    : g.result === 'not reached'
                      ? { state: 'stale' as const }
                      : {})}
                >
                  {g.name}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {stop?.name}: {stop?.finds}.{' '}
            {mistake === 'brace'
              ? 'The chart cannot be rendered at all.'
              : mistake === 'type'
                ? 'The YAML is valid, but it is no valid Deployment.'
                : 'For every tool this is a valid number. Only the rendered diff shows the change.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 4: a new chart version reads another key. */
export function HelmRenamedKey() {
  const [major, setMajor] = useState<'2' | '3'>('2')
  const [updated, setUpdated] = useState(false)
  const values = updated ? NEW_KEY : OLD_KEY
  const level = logLevel(major === '2' ? 2 : 3, values)
  return (
    <VisualFrame id="helm-renamed-key">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Choice
              label="Vendored chart"
              options={[
                { value: '2', label: 'version 2.8.0' },
                { value: '3', label: 'version 3.0.0' },
              ]}
              value={major}
              onChange={setMajor}
            />
            <Toggle label="Use the new key" pressed={updated} onChange={setUpdated} />
          </div>
          <Scene still={reducedMotion}>
            <div className="boxes">
              <Place name="Your values file" kind="store" stack>
                <Token id="yours" rev={String(updated)}>
                  {yaml(values)[0]}
                </Token>
              </Place>
              <Place name="The chart reads" kind="store" stack>
                <Token id="reads" rev={major}>
                  {major === '2' ? 'logLevel' : 'log.level'}, default info
                </Token>
              </Place>
              <Place name="Rendered" stack>
                <Token
                  id="rendered"
                  rev={level}
                  from="yours"
                  {...(level === 'warn'
                    ? { word: 'your value' }
                    : { state: 'failed' as const, word: 'the default' })}
                >
                  LOG_LEVEL=<strong>{level}</strong>
                </Token>
              </Place>
            </div>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {level === 'warn'
              ? 'Your file and the chart use the same key, so your value arrives.'
              : 'No error anywhere: the chart does not know your key and takes its default. A diff of the chart’s values.yaml would show the new name.'}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

const FILE_ENTRIES = [
  { value: '$values/values/dev/airflow.yaml', label: '$values/values/dev/airflow.yaml' },
  { value: 'values/dev/airflow.yaml', label: 'values/dev/airflow.yaml' },
  { value: 'values.yaml', label: 'values.yaml' },
] as const

/** Learn step 5: with and without $values, a path starts in another folder. */
export function HelmValuesRef() {
  const [entry, setEntry] = useState<(typeof FILE_ENTRIES)[number]['value']>(FILE_ENTRIES[0].value)
  const { path, found } = lookUp(entry)
  return (
    <VisualFrame id="helm-values-ref">
      {({ reducedMotion }) => (
        <>
          <Choice
            label="Entry in valueFiles"
            options={FILE_ENTRIES}
            value={entry}
            onChange={setEntry}
          />
          <Scene still={reducedMotion}>
            <Place name="Argo CD looks for" kind="process" stack>
              <Token
                id="path"
                rev={path}
                {...(found
                  ? { state: 'active' as const, word: 'found' }
                  : { state: 'failed' as const, word: 'no such file' })}
              >
                {path}
              </Token>
            </Place>
            <Place name="Repository platform-infra" kind="store" stack>
              {REPO_FILES.map((f) => (
                <Token
                  key={f}
                  id={f}
                  {...(f === path && { state: 'active' as const, word: 'used' })}
                >
                  {f}
                </Token>
              ))}
            </Place>
          </Scene>
          <p className="viz__note" aria-live="polite">
            {entry.startsWith('$values')
              ? '$values stands for the root of the source that has ref: values.'
              : `Without $values, a path starts in the folder of the chart, ${CHART_PATH}.${found ? '' : ' The render fails, and nothing is applied.'}`}
          </p>
        </>
      )}
    </VisualFrame>
  )
}
