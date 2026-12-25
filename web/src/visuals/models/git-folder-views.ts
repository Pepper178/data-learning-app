// Small models for the Learn steps of Git folders. Checked against
// https://docs.databricks.com/aws/en/repos/git-operations-with-repos (switching branches changes
// the files of the folder; pull brings in remote changes) and .../aws/en/repos/ (notebooks in
// source format are committed without outputs).
import type { Machine } from '../kit/sim'

export interface SwitchState {
  branch: 'main' | 'feature/dates'
}
export type SwitchEvent = { type: 'switch'; to: SwitchState['branch'] }

export const SWITCH: Machine<SwitchState, SwitchEvent> = {
  initial: { branch: 'feature/dates' },
  intro: 'You committed and pushed clean_dates.py on feature/dates. It is not on main.',
  step: (s, e) =>
    e.to === s.branch
      ? null
      : {
          state: { branch: e.to },
          note:
            e.to === 'main'
              ? 'The folder now shows main, so clean_dates.py is gone from the workspace. The commit keeps it.'
              : 'Back on the feature branch, and the file is there again.',
        },
  next: () => null,
}

export interface MergeState {
  merged: boolean
  pulled: boolean
}
export type MergeEvent = { type: 'merge' } | { type: 'pull' }

export const MERGE: Machine<MergeState, MergeEvent> = {
  initial: { merged: false, pulled: false },
  intro: 'A pull request changes report.py and waits for review.',
  step: (s, e) => {
    if (e.type === 'merge')
      return s.merged
        ? null
        : {
            state: { ...s, merged: true },
            note: 'Merged on the provider. Your folder has not asked for anything, so it still has the old file.',
          }
    return !s.merged || s.pulled
      ? null
      : {
          state: { ...s, pulled: true },
          note: 'Pull brings the merged commit into the folder.',
        }
  },
  next: () => null,
}
