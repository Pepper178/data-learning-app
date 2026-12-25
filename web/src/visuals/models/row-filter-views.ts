// Small models for the Learn steps of row filters and masks. Sources as in row-filter-mask.ts.
import type { Machine } from '../kit/sim'

export const USERS = ['lan@x.io', 'bo@x.io'] as const
export type User = (typeof USERS)[number]

export const TICKETS = [
  { ticket: 'T-1', owner: 'lan@x.io' },
  { ticket: 'T-2', owner: 'bo@x.io' },
  { ticket: 'T-3', owner: 'lan@x.io' },
] as const

export const CARDS = ['4111 0000 1234', '5500 0000 9876', '3400 0000 5555']
export const maskCard = (card: string, payments: boolean) =>
  payments ? card : `**** **** ${card.slice(-4)}`

export interface TablesState {
  masked: boolean
  leads: boolean
}
export type TablesEvent = { type: 'mask' } | { type: 'create' }

export const PER_TABLE: Machine<TablesState, TablesEvent> = {
  initial: { masked: false, leads: false },
  intro: 'customers has an email column and no mask yet.',
  step: (s, e) => {
    if (e.type === 'mask')
      return s.masked
        ? null
        : {
            state: { ...s, masked: true },
            note: 'ALTER TABLE customers ... SET MASK binds the function to this one column of this one table.',
          }
    return s.leads
      ? null
      : {
          state: { ...s, leads: true },
          note: 'A new table leads with an email column. It has no mask until someone runs ALTER TABLE on it.',
        }
  },
  next: () => null,
}
