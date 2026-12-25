// Small models for the Learn steps of the hierarchy lesson. Checked against
// https://docs.databricks.com/aws/en/volumes/ (volume paths) and
// https://docs.databricks.com/aws/en/catalogs/binding (a catalog can be limited to chosen
// workspaces).
import type { Machine } from '../kit/sim'

export const PARTS = [
  ['Volumes', 'The fixed start of every volume path.'],
  ['main', 'The catalog.'],
  ['sales', 'The schema.'],
  ['landing', 'The volume, an object in the schema like a table.'],
  ['a.csv', 'A file inside the volume. It is not an object of its own.'],
] as const

export interface GroupState {
  ben: boolean
  lan: boolean
}
export type GroupEvent = { type: 'join' } | { type: 'leave' }

export const GROUPS: Machine<GroupState, GroupEvent> = {
  initial: { ben: false, lan: true },
  intro: 'One grant exists: SELECT on main.finance to the group finance.',
  step: (s, e) => {
    if (e.type === 'join')
      return s.ben
        ? null
        : {
            state: { ...s, ben: true },
            note: 'Ben is added to the group and can read. No new grant.',
          }
    return s.lan
      ? {
          state: { ...s, lan: false },
          note: 'Lan leaves the group and loses access. No REVOKE needed.',
        }
      : null
  },
  next: () => null,
}
