// The parts every de2-modeling visual is built from: real tables, a worked case with one
// control, a small scene in a Learn step and the full simulation in a See step.
import { useState, type ReactNode } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout, type Tone } from './kit/controls'
import { MiniSim } from './kit/MiniSim'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer, type SimActionsProps } from './kit/SimControls'
import type { Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import type { Case, TableData } from './models/model-parts'
import type { Asked, PredictEvent } from './models/predict-once'
import { PredictOnce } from './predict-once'

export function DbTable({ t }: { t: TableData }) {
  return (
    <div className="db" role="region" aria-label={t.name}>
      <table className="table db__table">
        <caption>{t.name}</caption>
        <thead>
          <tr>
            {t.cols.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => (
            <tr key={i} className={r.state ? `is-${r.state}` : undefined}>
              {r.cells.map((cell, k) => (
                <td key={k}>
                  {cell}
                  {k === 0 && r.word && <span className="state-word db__word">{r.word}</span>}
                </td>
              ))}
            </tr>
          ))}
          {t.rows.length === 0 && (
            <tr>
              <td colSpan={t.cols.length}>{t.empty ?? 'no rows'}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

export function Tables({ list }: { list: readonly TableData[] }) {
  return (
    <div className="db-set">
      {list.map((t) => (
        <DbTable key={t.name} t={t} />
      ))}
    </div>
  )
}

interface WorkedProps<T extends string> {
  id: string
  label: string
  options: readonly [{ value: T; label: string }, ...{ value: T; label: string }[]]
  view: (value: T) => Case
  codeLabel?: string
}

/** A worked example: one choice changes the statement and the result it gives. */
export function Worked<T extends string>({
  id,
  label,
  options,
  view,
  codeLabel = 'SQL',
}: WorkedProps<T>) {
  const [value, setValue] = useState<T>(options[0].value)
  const c = view(value)
  return (
    <VisualFrame id={id}>
      {() => (
        <>
          <Choice label={label} options={options} value={value} onChange={setValue} />
          <CodePanel label={codeLabel} lines={c.code} />
          <Tables list={c.tables} />
          <p className="viz__note" aria-live="polite">
            {c.note}
          </p>
        </>
      )}
    </VisualFrame>
  )
}

interface MiniViewProps<S, E> {
  id: string
  sim: Sim<S, E>
  label: string
  actions: SimActionsProps<S, NoInfer<E>>['actions']
  tables: readonly TableData[]
  code?: readonly string[]
}

export function MiniView<S, E>({ id, sim, label, actions, tables, code }: MiniViewProps<S, E>) {
  return (
    <VisualFrame id={id}>
      {() => (
        <>
          <Tables list={tables} />
          <MiniSim sim={sim} label={label} actions={actions} />
          {code && <CodePanel label="SQL" lines={code} />}
        </>
      )}
    </VisualFrame>
  )
}

export interface Stat {
  value: string
  label: string
  tone?: Tone
}

interface SimViewProps<S, E> {
  id: string
  sim: Sim<Asked<S>, E | PredictEvent>
  /** A scenario chooser above the scene. */
  chooser?: ReactNode
  tables: readonly TableData[]
  code: readonly string[]
  codeLabel: string
  current: readonly number[]
  stats: readonly Stat[]
  note: string
  actions: SimActionsProps<Asked<S>, NoInfer<E> | PredictEvent>['actions']
  breaks: SimActionsProps<Asked<S>, NoInfer<E> | PredictEvent>['actions']
}

/** The layout of every See simulation in this component. */
export function SimView<S, E>(p: SimViewProps<S, E>) {
  return (
    <VisualFrame id={p.id}>
      {() => (
        <>
          {p.chooser}
          <SimColumns
            side={
              <>
                <CodePanel label={p.codeLabel} lines={p.code} current={p.current} />
                <div className="readouts">
                  {p.stats.map((s) => (
                    <Readout key={s.label} {...s} />
                  ))}
                </div>
                <p className="viz__note">{p.note}</p>
              </>
            }
          >
            <Tables list={p.tables} />
            <SimPlayer sim={p.sim} />
            <PredictOnce sim={p.sim} />
            <SimActions sim={p.sim} label="Your turn" actions={p.actions} />
            <SimActions sim={p.sim} label="Break it" actions={p.breaks} />
          </SimColumns>
        </>
      )}
    </VisualFrame>
  )
}
