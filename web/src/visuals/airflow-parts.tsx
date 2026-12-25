import { Fragment, type CSSProperties, type ReactNode } from 'react'

import { Token, type PartState } from './kit/Scene'

// Drawings the Airflow visuals share: spans on a time axis, slots over time, and a DAG.

const percent = (value: number, columns: number) => `${(value / columns) * 100}%`

interface TimelineProps {
  label: string
  /** One label per column, written where the column starts. */
  ticks: readonly string[]
  /** The current time in columns from the left; drawn through every row. */
  now?: number | undefined
  nowLabel?: string
  children: ReactNode
}

/** Rows on one time axis. The words of every row say what its bar shows. */
export function Timeline({ label, ticks, now, nowLabel, children }: TimelineProps) {
  const style = {
    '--tl-columns': ticks.length,
    ...(now !== undefined && { '--tl-now': percent(now, ticks.length) }),
  } as CSSProperties
  return (
    <div className={`tl${now === undefined ? '' : ' has-now'}`} style={style}>
      <p className="viz__stage">{label}</p>
      <div className="tl__axis" aria-hidden="true">
        {ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      <ul className="tl__rows">{children}</ul>
      {nowLabel && <p className="tl__key">Dashed line: {nowLabel}</p>}
    </div>
  )
}

export interface Span {
  from: number
  to: number
  state?: PartState
}

interface TimelineRowProps {
  /** Columns of the timeline. */
  columns: number
  name: ReactNode
  word?: string
  children?: ReactNode
  spans: readonly Span[]
  /** Moments drawn as a pointer. */
  marks?: readonly number[]
}

export function TimelineRow({
  columns,
  name,
  word,
  children,
  spans,
  marks = [],
}: TimelineRowProps) {
  return (
    <li className="tl__row">
      <div className="tl__name">
        <strong>{name}</strong>
        {word && <span className="state-word">{word}</span>}
      </div>
      {children && <div className="tl__text">{children}</div>}
      <div className="tl__track" aria-hidden="true">
        {spans.map((s, i) => (
          <span
            key={i}
            className={`tl__bar is-${s.state ?? 'idle'}`}
            style={{ left: percent(s.from, columns), width: percent(s.to - s.from, columns) }}
          />
        ))}
        {marks.map((m, i) => (
          <span key={i} className="tl__mark" style={{ left: percent(m, columns) }} />
        ))}
      </div>
    </li>
  )
}

export interface SlotCell {
  /** Up to four characters; the legend or caption says what they mean. */
  text: string
  /** Read aloud instead of the short text. */
  say?: string
  state?: PartState
}

interface SlotGridProps {
  caption: string
  /** Heading of the first column. */
  corner: string
  columns: readonly string[]
  rows: readonly { name: string; cells: readonly (SlotCell | null)[] }[]
}

/** What held each slot in each period. A period that has not happened yet is an empty cell. */
export function SlotGrid({ caption, corner, columns, rows }: SlotGridProps) {
  return (
    <table className="slot-grid">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{corner}</th>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <th scope="row">{row.name}</th>
            {columns.map((c, i) => {
              const cell = row.cells[i]
              return cell ? (
                <td key={c} className={`is-${cell.state ?? 'idle'}`}>
                  {cell.say ? (
                    <>
                      <span aria-hidden="true">{cell.text}</span>
                      <span className="visually-hidden">{cell.say}</span>
                    </>
                  ) : (
                    cell.text
                  )}
                </td>
              ) : (
                <td key={c} />
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export interface GraphNode {
  id: string
  state?: PartState
  word: string
  /** A second line, such as the trigger rule. */
  detail?: string
}

interface TaskGraphProps {
  /** Layers from the first task to the last; a layer may have several tasks. */
  layers: readonly (readonly GraphNode[])[]
  /** Dependencies between neighbouring layers. */
  edges: readonly (readonly [from: string, to: string])[]
}

/** A DAG drawn from top to bottom, with a line for every dependency. Use inside a Scene. */
export function TaskGraph({ layers, edges }: TaskGraphProps) {
  const middle = (layer: readonly GraphNode[], id: string) => {
    const i = layer.findIndex((n) => n.id === id)
    return i < 0 ? null : ((i + 0.5) / layer.length) * 100
  }
  return (
    <div className="task-graph" data-place="graph">
      {layers.map((layer, l) => {
        const next = layers[l + 1]
        return (
          <Fragment key={l}>
            <div className="task-graph__layer">
              {layer.map((n) => (
                <Token
                  key={n.id}
                  id={`task-${n.id}`}
                  rev={n.word}
                  {...(n.state && { state: n.state })}
                  word={n.word}
                >
                  <strong>{n.id}</strong>
                  {n.detail && (
                    <>
                      <br />
                      {n.detail}
                    </>
                  )}
                </Token>
              ))}
            </div>
            {next && (
              <svg
                className="task-graph__edges"
                viewBox="0 0 100 20"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {edges.map(([from, to]) => {
                  const x1 = middle(layer, from)
                  const x2 = middle(next, to)
                  return (
                    x1 !== null &&
                    x2 !== null && <line key={`${from} ${to}`} x1={x1} y1="0" x2={x2} y2="20" />
                  )
                })}
              </svg>
            )}
          </Fragment>
        )
      })}
    </div>
  )
}
