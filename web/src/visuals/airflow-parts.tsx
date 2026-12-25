import type { CSSProperties, ReactNode } from 'react'

import type { PartState } from './kit/Scene'

// Drawings the Airflow visuals share: spans on a time axis, and slots over time.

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
