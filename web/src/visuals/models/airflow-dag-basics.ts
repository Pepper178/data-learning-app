// Two small mechanisms for the first Airflow lesson, checked 2026-12-25 against:
// - DAG runs and task instances:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/dag-run.html
// - top-level code and min_file_process_interval (30 s by default):
//   https://airflow.apache.org/docs/apache-airflow/stable/best-practices.html
//   https://airflow.apache.org/docs/apache-airflow/stable/configurations-ref.html
import type { Machine } from '../kit/sim'

export const TASK_NAMES = ['extract', 'load', 'report'] as const

export interface RunsState {
  /** One entry per DAG run: have its task instances finished? */
  runs: readonly boolean[]
}
export type RunsEvent = 'night' | 'work'
export const MAX_RUNS = 3

export const runsMachine: Machine<RunsState, RunsEvent> = {
  initial: { runs: [] },
  intro: 'The DAG file names three tasks. Nothing has run yet, so the database has no run.',
  step: ({ runs }, e) => {
    const n = runs.length
    if (e === 'night')
      return n === MAX_RUNS || runs.at(-1) === false
        ? null
        : {
            state: { runs: [...runs, false] },
            note: `Night ${n + 1}: the scheduler creates a DAG run and one task instance per task, 3 new rows. The DAG file did not change.`,
          }
    return runs.at(-1) === false
      ? {
          state: { runs: [...runs.slice(0, -1), true] },
          note: `The task instances of night ${n} end as success. Rows of other nights keep their own state.`,
        }
      : null
  },
  next: ({ runs }) => (runs.at(-1) === false ? 'work' : runs.length < MAX_RUNS ? 'night' : null),
}

export interface ParseState {
  topLevel: boolean
  parses: number
  runs: number
  /** Queries sent to Postgres by parsing and by task runs. */
  queries: number
}
export type ParseEvent = 'parse' | 'run' | 'move'

export const parseMachine: Machine<ParseState, ParseEvent> = {
  initial: { topLevel: true, parses: 0, runs: 0, queries: 0 },
  intro: 'The query stands at the top level of the DAG file. Let some time pass.',
  step: (s, e) => {
    if (e === 'move')
      return {
        state: { ...s, topLevel: !s.topLevel },
        note: s.topLevel
          ? 'The query now stands inside the task. Parsing reads the function but does not run its body.'
          : 'The query is back at the top level, outside every task.',
      }
    if (e === 'parse')
      return {
        state: { ...s, parses: s.parses + 1, queries: s.queries + (s.topLevel ? 1 : 0) },
        note: s.topLevel
          ? 'The DAG processor parses the file: Python runs every top-level line, so the query runs although no task did.'
          : 'The DAG processor parses the file. No query: the body of a task runs only when the task runs.',
      }
    // The worker loads the DAG file too before it runs a task, so top-level code runs there.
    return {
      state: { ...s, runs: s.runs + 1, queries: s.queries + 1 },
      note: s.topLevel
        ? 'The task runs. The worker loads the DAG file first, so the top-level query runs there as well.'
        : 'The task runs, and its body sends the query: once, when the result is needed.',
    }
  },
  next: (s) => (s.parses < 5 ? 'parse' : null),
}

export function parseCode(topLevel: boolean): string[] {
  const query = 'ids = hook.get_records(SQL)'
  return topLevel
    ? [query, '', '@task', 'def load():', '    copy_orders(ids)']
    : ['@task', 'def load():', `    ${query}`, '    copy_orders(ids)']
}

/** The line that sends the query. */
export const queryLine = (topLevel: boolean) => (topLevel ? 0 : 2)
