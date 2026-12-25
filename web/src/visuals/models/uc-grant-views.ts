// Small machines for the Learn steps of the grants lesson. Sources as in
// uc-grant-inheritance.ts; MODIFY for writing and BROWSE for metadata only are from the
// privileges page there.
import type { Machine } from '../kit/sim'

export type Task = 'read' | 'write' | 'browse'

export const TASKS: Record<Task, { label: string; needs: [string, string][]; note: string }> = {
  read: {
    label: 'Read orders',
    needs: [
      ['catalog main', 'USE CATALOG'],
      ['schema main.sales', 'USE SCHEMA'],
      ['table orders', 'SELECT'],
    ],
    note: 'One privilege on each level of the name.',
  },
  write: {
    label: 'Add rows',
    needs: [
      ['catalog main', 'USE CATALOG'],
      ['schema main.sales', 'USE SCHEMA'],
      ['table orders', 'SELECT'],
      ['table orders', 'MODIFY'],
    ],
    note: 'Everything a reader needs, and MODIFY on the table too.',
  },
  browse: {
    label: 'Find it in search',
    needs: [['catalog main', 'BROWSE']],
    note: 'BROWSE shows that the table exists and what its columns are. No rows.',
  },
}

export interface FlowState {
  granted: boolean
  hr: boolean
  tried: boolean
}
export type FlowEvent = { type: 'grant' } | { type: 'schema' } | { type: 'revoke' }

export const FLOW: Machine<FlowState, FlowEvent> = {
  initial: { granted: false, hr: false, tried: false },
  intro: 'Catalog main has one schema, sales. The group finance has no SELECT yet.',
  step: (s, e) => {
    if (e.type === 'grant')
      return s.granted
        ? null
        : {
            state: { ...s, granted: true },
            note: 'GRANT SELECT ON CATALOG main covers every table inside, at any depth.',
          }
    if (e.type === 'schema')
      return s.hr
        ? null
        : {
            state: { ...s, hr: true },
            note: s.granted
              ? 'A new schema hr with a table staff. The catalog grant covers it too, at once.'
              : 'A new schema hr with a table staff. There is no grant to cover it.',
          }
    return !s.granted || s.tried
      ? null
      : {
          state: { ...s, tried: true },
          note: 'REVOKE SELECT ON TABLE orders changes nothing: the grant is on the catalog, not on the table.',
        }
  },
  next: () => null,
}

export interface TwoState {
  analysts: boolean
  auditors: boolean
}
export type TwoEvent = { type: 'revoke'; group: keyof TwoState }

export const TWO: Machine<TwoState, TwoEvent> = {
  initial: { analysts: true, auditors: true },
  intro: 'Rosa is in two groups. Each has SELECT on schema main.sales.',
  step: (s, e) => {
    if (!s[e.group]) return null
    const state = { ...s, [e.group]: false }
    return {
      state,
      note:
        state.analysts || state.auditors
          ? `Revoked from ${e.group}. Rosa still reads, through the other group. No rule says "Rosa may not".`
          : `Revoked from ${e.group}. No grant allows it now, so Rosa cannot read.`,
    }
  },
  next: () => null,
}
