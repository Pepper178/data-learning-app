// Small models for the Learn steps of the ABAC lesson. Sources as in abac-tag-policies.ts; that
// a policy needs MANAGE (or ownership) and EXECUTE, and that a mask set by hand conflicts with
// a policy mask on the same column, are from .../abac/core-concepts and .../policy-evaluation.
import type { Machine } from '../kit/sim'

export type Who = 'analyst' | 'admin' | 'job'

export const WHO: Record<Who, { label: string; admin: boolean; note: string }> = {
  analyst: { label: 'Analyst', admin: false, note: 'In account users, not in admins: masked.' },
  admin: { label: 'Admin', admin: true, note: 'Named in EXCEPT: the policy skips this person.' },
  job: {
    label: 'Job service principal',
    admin: false,
    note: 'A service principal is in account users too: masked, unless you add it to EXCEPT.',
  },
}

export interface BothState {
  hand: boolean
  policy: boolean
}
export type BothEvent = { type: 'hand' } | { type: 'policy' }

export const BOTH: Machine<BothState, BothEvent> = {
  initial: { hand: false, policy: false },
  intro: 'The column customers.email is tagged pii. No mask applies to it yet.',
  step: (s, e) => {
    if (s[e.type]) return null
    const state = { ...s, [e.type]: true }
    return {
      state,
      note:
        state.hand && state.policy
          ? 'A mask set by hand and a different mask from a policy now meet on one column. The query is blocked until one is removed.'
          : e.type === 'hand'
            ? 'SET MASK name_m: one function on this one column.'
            : 'The policy masks the column with email_m, because of its tag.',
    }
  },
  next: () => null,
}
