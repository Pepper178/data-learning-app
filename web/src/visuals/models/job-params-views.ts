// Small machines for the Learn steps of the parameters lesson.
// Dynamic value references: https://docs.databricks.com/aws/en/jobs/dynamic-value-references
// A repair re-runs tasks as part of the original run, so the run id stays:
// https://github.com/databricks/databricks-sdk-py/blob/main/databricks/sdk/service/jobs.py
// Task values: https://docs.databricks.com/aws/en/jobs/task-values
import type { Machine } from '../kit/sim'

export interface RefState {
  runs: number
  attempt: number
}
export type RefEvent = { type: 'run' } | { type: 'repair' }

export const runId = (runs: number) => 5100 + runs * 7

export const REFS: Machine<RefState, RefEvent> = {
  initial: { runs: 1, attempt: 1 },
  intro: 'The text on the left never changes. Compare what two runs receive.',
  step: (s, event) => {
    if (event.type === 'run')
      return {
        state: { runs: s.runs + 1, attempt: 1 },
        note: `A new run: a new run id, ${runId(s.runs + 1)}. The job id is the same as before.`,
      }
    return {
      state: { ...s, attempt: s.attempt + 1 },
      note: 'A repair runs the task again inside the same run: the run id stays, the execution count goes up.',
    }
  },
  next: () => null,
}

export interface ValueState {
  stored: boolean
  read: boolean
}
export type ValueEvent = { type: 'set' } | { type: 'get' }

export const VALUES: Machine<ValueState, ValueEvent> = {
  initial: { stored: false, read: false },
  intro: 'The task load_files finds the newest id. The task merge_new needs it.',
  step: (s, event) => {
    if (event.type === 'set')
      return s.stored
        ? null
        : {
            state: { ...s, stored: true },
            note: 'load_files sets max_id. The value is kept with this job run.',
          }
    return !s.stored || s.read
      ? null
      : {
          state: { ...s, read: true },
          note: 'merge_new asks for the key max_id of the task load_files and gets 90214.',
        }
  },
  next: () => null,
}
