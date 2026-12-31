// The layout that the Python and dbt simulations share: a scene with its controls, and the code
// with the numbers beside it.
import { useState, type ReactNode } from 'react'

import { CodePanel } from './kit/CodePanel'
import { Choice, Readout } from './kit/controls'
import { SimColumns } from './kit/SimColumns'
import { SimActions, SimPlayer, type SimActionsProps } from './kit/SimControls'
import type { Sim } from './kit/useSim'
import { VisualFrame } from './kit/VisualFrame'
import { Tables, type Stat } from './model-parts'
import type { TableData } from './models/model-parts'

export interface LayoutProps<S, E> {
  sim: Sim<S, E>
  tables: readonly TableData[]
  /** Drawn below the tables. */
  scene?: ReactNode
  code: readonly string[]
  current?: number | readonly number[]
  stats: readonly Stat[]
  question?: ReactNode
  codeLabel?: string
  actions: SimActionsProps<S, NoInfer<E>>['actions']
}

/** Tables and controls on the left, code and numbers on the right. */
export function Layout<S, E>(p: LayoutProps<S, E>) {
  return (
    <SimColumns
      side={
        <>
          <CodePanel
            label={p.codeLabel ?? 'Python, shortened'}
            lines={p.code}
            {...(p.current !== undefined && { current: p.current })}
          />
          <div className="readouts">
            {p.stats.map((s) => (
              <Readout key={s.label} {...s} />
            ))}
          </div>
        </>
      }
    >
      <Tables list={p.tables} />
      {p.scene}
      <SimPlayer sim={p.sim} />
      {p.question}
      <SimActions sim={p.sim} label="Do" actions={p.actions} />
    </SimColumns>
  )
}

export interface PickProps<T extends string> {
  id: string
  label: string
  options: readonly { value: T; label: string }[]
  first: T
  children: (value: T) => ReactNode
}

/** A visual with one choice above it; a new choice starts a new run. */
export function Pick<T extends string>({ id, label, options, first, children }: PickProps<T>) {
  const [value, setValue] = useState<T>(first)
  return (
    <VisualFrame id={id}>
      {() => (
        <>
          <Choice label={label} options={options} value={value} onChange={setValue} />
          {children(value)}
        </>
      )}
    </VisualFrame>
  )
}
