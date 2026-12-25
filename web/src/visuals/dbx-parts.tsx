import type { ReactNode } from 'react'

/** A small table for the worked examples of the Databricks lessons. */
export function Rows({
  head,
  rows,
}: {
  head: readonly string[]
  rows: readonly (readonly string[])[]
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The one line that changes with a control, announced. */
export function Say({ children }: { children: ReactNode }) {
  return (
    <p className="viz__note" aria-live="polite">
      {children}
    </p>
  )
}
