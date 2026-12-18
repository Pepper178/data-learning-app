// COPY INTO remembers the files it loaded. Simplified from the Databricks COPY INTO docs:
// a rerun skips files already loaded from the source, even if a file was changed after it was
// loaded; COPY_OPTIONS ('force' = 'true') turns that off and loads every matching file again.
export type Scenario = 'rerun' | 'newfile' | 'edited'

export interface Step {
  sql: string
  loaded: string[]
  skipped: string[]
  why: string
}

export interface Outcome {
  rows: number
  /** Rows loaded more than once (duplicates, or stale and fresh copies of the same file). */
  extra: number
  ledger: string[]
}

const ROWS = 100

export const SCENARIOS: Record<Scenario, string> = {
  rerun: 'The job is rerun; no new files',
  newfile: 'c.csv lands, then the job runs',
  edited: 'a.csv is fixed and re-uploaded',
}

export function code(force: boolean): string[] {
  return [
    'COPY INTO main.bronze.payments',
    "FROM '/Volumes/main/raw/payments/'",
    'FILEFORMAT = CSV',
    "FORMAT_OPTIONS ('header' = 'true')",
    force ? "COPY_OPTIONS ('force' = 'true');" : "COPY_OPTIONS ('mergeSchema' = 'true');",
  ]
}

export function steps(s: Scenario, force: boolean): Step[] {
  const first: Step = {
    sql: 'run 1',
    loaded: ['a.csv', 'b.csv'],
    skipped: [],
    why: 'Run 1 loads a.csv and b.csv, 200 rows, and records both files as loaded',
  }
  const files = s === 'newfile' ? ['a.csv', 'b.csv', 'c.csv'] : ['a.csv', 'b.csv']
  if (force) {
    const why =
      s === 'edited'
        ? 'Run 2 with force: every file loads again, so the fixed a.csv and b.csv both come in a second time'
        : `Run 2 with force: every file in the folder loads again, ${files.length * ROWS} rows`
    return [first, { sql: 'run 2', loaded: files, skipped: [], why }]
  }
  if (s === 'rerun')
    return [
      first,
      {
        sql: 'run 2',
        loaded: [],
        skipped: ['a.csv', 'b.csv'],
        why: 'Run 2 finds only files it already loaded, so it loads nothing',
      },
    ]
  if (s === 'newfile')
    return [
      first,
      {
        sql: 'run 2',
        loaded: ['c.csv'],
        skipped: ['a.csv', 'b.csv'],
        why: 'Run 2 loads only c.csv; a.csv and b.csv are skipped',
      },
    ]
  return [
    first,
    {
      sql: 'run 2',
      loaded: [],
      skipped: ['a.csv', 'b.csv'],
      why: 'Run 2 skips the fixed a.csv: it was loaded once, and a change to the file does not make it new',
    },
  ]
}

export function outcome(s: Scenario, force: boolean): Outcome {
  const all = steps(s, force)
  const loads = all.flatMap((st) => st.loaded)
  const ledger = [...new Set(loads)]
  const rows = loads.length * ROWS
  return { rows, extra: rows - ledger.length * ROWS, ledger }
}
