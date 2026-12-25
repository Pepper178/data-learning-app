import { useState } from 'react'

import { Say } from './dbx-parts'
import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, Slider, Toggle } from './kit/controls'
import { Place, Scene, Token } from './kit/Scene'
import { VisualFrame } from './kit/VisualFrame'

import { SYMPTOMS, TRIAGE, type Symptom } from './models/dbx-failure-triage'
import {
  importedVersion,
  partitionFate,
  partitions,
  REASONS,
  TASK_MEMORY,
  type Reason,
} from './models/dbx-failure-views'

export default function DbxFailureTriage() {
  const [symptom, setSymptom] = useState<Symptom>('start')
  const t = TRIAGE[symptom]

  return (
    <VisualFrame id="dbx-failure-triage">
      {() => (
        <>
          <div className="controls">
            <Choice label="Symptom" options={SYMPTOMS} value={symptom} onChange={setSymptom} />
          </div>
          <p className="viz__note">{t.why}.</p>
          <CodePanel label="What to do" lines={t.code} current={t.code.length - 1} />
          <div className="readouts">
            <Readout value={t.lookIn} label="look in" />
            <Readout value={t.cause} label="likely cause" />
            <Readout value={t.fix} label="first fix" tone="good" />
          </div>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 1: the termination reason in the event log says which problem it is. */
export function TerminationReason() {
  const [id, setId] = useState<Reason>('script')
  const r = REASONS[id]
  return (
    <VisualFrame id="termination-reason">
      {() => (
        <>
          <Choice<Reason>
            label="Three clusters that did not start"
            options={(Object.keys(REASONS) as Reason[]).map((value) => ({
              value,
              label: REASONS[value].label,
            }))}
            value={id}
            onChange={setId}
          />
          <CodePanel
            label="Event log, TERMINATING, JSON"
            lines={['"reason": {', ' "code":', `"${r.code}"`, '}']}
            current={2}
          />
          <Say>{r.next}</Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 2: which installed version an import gets. */
export function LibraryPrecedence() {
  const [compute, setCompute] = useState(true)
  const [notebook, setNotebook] = useState(false)
  const got = importedVersion(compute, notebook)
  const layer = (id: string, name: string, version: string, on: boolean) => (
    <Token
      id={id}
      state={!on ? 'idle' : got.from === id ? 'active' : 'stale'}
      word={!on ? 'not installed' : got.from === id ? 'imported' : 'hidden'}
    >
      {name}: requests {version}
    </Token>
  )
  return (
    <VisualFrame id="library-precedence">
      {({ reducedMotion }) => (
        <>
          <div className="controls">
            <Toggle label="Compute-scoped install" pressed={compute} onChange={setCompute} />
            <Toggle label="%pip install here" pressed={notebook} onChange={setNotebook} />
          </div>
          <Scene still={reducedMotion}>
            <Place name="This notebook looks, top first" stack>
              {layer('notebook', 'notebook', '2.33.0', notebook)}
              {layer('compute', 'compute', '2.32.3', compute)}
              {layer('runtime', 'runtime', '2.31.0', true)}
            </Place>
          </Scene>
          <Say>
            In a fresh Python session, import requests gets {got.version}. The version numbers are
            examples.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}

/** Learn step 3: one hot key makes one task too big for its executor. */
export function ExecutorOomTasks() {
  const [hot, setHot] = useState(2)
  const sizes = partitions(hot)
  return (
    <VisualFrame id="executor-oom-tasks">
      {({ reducedMotion }) => (
        <>
          <Slider
            label="Rows of one customer"
            min={1}
            max={8}
            value={hot}
            onChange={setHot}
            format={(v) => `${v} GB`}
          />
          <Scene still={reducedMotion}>
            <Place name={`Tasks, ${TASK_MEMORY} GB of memory each`} kind="process" stack>
              {sizes.map((size, i) => {
                const fate = partitionFate(size)
                return (
                  <Token
                    key={i}
                    id={`task-${i}`}
                    rev={size}
                    state={
                      fate === 'out of memory' ? 'failed' : fate === 'spills' ? 'waiting' : 'idle'
                    }
                    word={fate}
                  >
                    task {i + 1}: {size} GB
                  </Token>
                )
              })}
            </Place>
          </Scene>
          <Say>
            The driver is fine in every case: these rows never go to it. Sizes and limits are a
            simplified example.
          </Say>
        </>
      )}
    </VisualFrame>
  )
}
