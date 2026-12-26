// Shared data shapes of the de2-modeling visuals: a small table and a worked case.
export type RowState = 'new' | 'failed' | 'stale' | 'active'

export interface Row {
  cells: readonly string[]
  state?: RowState
  /** The state in words, shown with the row. */
  word?: string
}

export interface TableData {
  name: string
  cols: readonly string[]
  rows: readonly Row[]
  /** Shown when there is no row. */
  empty?: string
}

export interface Case {
  code: readonly string[]
  tables: readonly TableData[]
  note: string
}

export const row = (cells: readonly (string | number)[], state?: RowState, word?: string): Row => ({
  cells: cells.map(String),
  ...(state && { state }),
  ...(word !== undefined && { word }),
})

export const table = (
  name: string,
  cols: readonly string[],
  rows: readonly Row[],
  empty?: string,
): TableData => ({ name, cols, rows, ...(empty !== undefined && { empty }) })
