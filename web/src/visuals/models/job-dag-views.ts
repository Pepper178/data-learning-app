// The worked examples of the Learn steps about tasks and the graph. Task types and their fields:
// https://docs.databricks.com/aws/en/jobs/configure-task
// SQL tasks: https://docs.databricks.com/aws/en/jobs/sql
import type { Machine } from '../kit/sim'

export type Work = 'notebook' | 'script' | 'job' | 'dashboard'

export const WORK: Record<Work, { label: string; type: string; yaml: string[]; note: string }> = {
  notebook: {
    label: 'a notebook',
    type: 'Notebook',
    yaml: ['notebook_task:', '  notebook_path: ../src/clean.py'],
    note: 'Parameters reach it as widgets.',
  },
  script: {
    label: 'a .py file',
    type: 'Python script',
    yaml: ['spark_python_task:', '  python_file: ../src/checks.py'],
    note: 'Parameters reach it as command-line arguments.',
  },
  job: {
    label: 'another job',
    type: 'Run Job',
    yaml: ['run_job_task:', '  job_id: 7001'],
    note: 'It starts that job and waits for its result, so both jobs stay separate. 7001 is an example id.',
  },
  dashboard: {
    label: 'a dashboard',
    type: 'Dashboard',
    yaml: ['dashboard_task:', '  dashboard_id: 01ef9a...', '  warehouse_id: 4b2c...'],
    note: 'It refreshes the dashboard on a SQL warehouse. The ids are examples.',
  },
}

export const STATEMENTS = [
  'CREATE OR REPLACE TABLE kpi_day …',
  'DELETE FROM kpi_day WHERE n = 0',
  'GRANT SELECT ON kpi_day TO sales',
] as const

export interface SqlState {
  done: number
}

export const SQL_FILE: Machine<SqlState, { type: 'next' }> = {
  initial: { done: 0 },
  intro: 'One SQL task, one file with three statements, one warehouse.',
  step: (s) =>
    s.done >= STATEMENTS.length
      ? null
      : {
          state: { done: s.done + 1 },
          note:
            s.done + 1 === STATEMENTS.length
              ? 'All three ran on the warehouse, in file order. The task succeeds.'
              : `Statement ${s.done + 1} ran on the warehouse. The next one follows it.`,
        },
  next: () => null,
}
