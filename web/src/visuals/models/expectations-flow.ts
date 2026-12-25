// One pipeline update with two expectations, row by row. Warn keeps the row and counts it, drop
// removes and counts it, fail stops the update, which is rolled back atomically. The docs promise
// metrics for warn and drop rules only (https://docs.databricks.com/aws/en/ldp/expectations).
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Action = 'warn' | 'drop' | 'fail'
export type Rule = 'has_id' | 'positive_amt'

export interface InRow {
  key: string
  id: string | null
  amount: number
}

export interface FlowState {
  actions: Record<Rule, Action>
  rows: readonly InRow[]
  /** Rows checked in this update. */
  checked: number
  status: 'running' | 'committed' | 'failed'
}

export type FlowEvent =
  | { type: 'action'; rule: Rule; action: Action }
  | { type: 'check' }
  | { type: 'commit' }
  | { type: 'fix' }

export const RULES: readonly Rule[] = ['has_id', 'positive_amt']
export const CONDITION: Record<Rule, string> = {
  has_id: 'payment_id IS NOT NULL',
  positive_amt: 'amount > 0',
}
export const BEFORE = ['p90', 'p91'] as const

const row = (key: string, amount: number, id: string | null = key): InRow => ({ key, id, amount })

export const ROWS: readonly InRow[] = [
  row('p1', 20),
  row('p2', -5),
  row('p3', 13),
  row('p4', 7, null),
  row('p5', 8),
  row('p6', 41),
]

export const passes = (r: InRow, rule: Rule) => (rule === 'has_id' ? r.id !== null : r.amount > 0)

export const broken = (r: InRow) => RULES.filter((rule) => !passes(r, rule))

export type Verdict = 'written' | 'kept, counted' | 'dropped' | 'stops the update'

export function verdict(actions: Record<Rule, Action>, r: InRow): Verdict {
  const hit = broken(r).map((rule) => actions[rule])
  if (hit.includes('fail')) return 'stops the update'
  if (hit.includes('drop')) return 'dropped'
  return hit.length > 0 ? 'kept, counted' : 'written'
}

/** Rows the update has ready to write, not yet committed. */
export const staged = (s: FlowState) =>
  s.rows
    .slice(0, s.checked)
    .filter((r) => ['written', 'kept, counted'].includes(verdict(s.actions, r)))

export const dropped = (s: FlowState) =>
  s.rows.slice(0, s.checked).filter((r) => verdict(s.actions, r) === 'dropped')

export const failures = (s: FlowState, rule: Rule) =>
  s.rows.slice(0, s.checked).filter((r) => !passes(r, rule)).length

/** How many rows the whole update adds to the table. */
export function willAdd(s: FlowState): number {
  const all = s.rows.map((r) => verdict(s.actions, r))
  if (all.includes('stops the update')) return 0
  return all.filter((v) => v !== 'dropped').length
}

const fresh = (s: FlowState): FlowState => ({ ...s, checked: 0, status: 'running' })

function step(s: FlowState, event: FlowEvent): Outcome<FlowState> | null {
  switch (event.type) {
    case 'action':
      if (s.actions[event.rule] === event.action) return null
      return {
        state: fresh({ ...s, actions: { ...s.actions, [event.rule]: event.action } }),
        note: `${event.rule} now ${event.action === 'warn' ? 'only warns' : event.action === 'drop' ? 'drops the row' : 'fails the update'}. This update starts over.`,
      }
    case 'check': {
      const r = s.rows[s.checked]
      if (!r || s.status !== 'running') return null
      const out = verdict(s.actions, r)
      const bad = broken(r)
      const state: FlowState = {
        ...s,
        checked: s.checked + 1,
        status: out === 'stops the update' ? 'failed' : 'running',
      }
      return {
        state,
        note:
          out === 'stops the update'
            ? `${r.key} breaks ${bad.join(' and ')}. The update stops and is rolled back: the table keeps only its old rows.`
            : bad.length === 0
              ? `${r.key} passes both rules. It is ready to write.`
              : `${r.key} breaks ${bad.join(' and ')}: ${out}.`,
      }
    }
    case 'commit': {
      if (s.status !== 'running' || s.checked < s.rows.length) return null
      return {
        state: { ...s, status: 'committed' },
        note: `The update commits ${staged(s).length} rows and records the counts in the event log.`,
      }
    }
    case 'fix':
      if (s.rows.every((r) => broken(r).length === 0)) return null
      return {
        state: fresh({
          ...s,
          rows: s.rows.map((r) => ({ ...r, id: r.key, amount: Math.abs(r.amount) })),
        }),
        note: 'The source data is repaired: every row now has an id and a positive amount. This update starts over.',
      }
  }
}

export const FLOW: Machine<FlowState, FlowEvent> = {
  initial: {
    actions: { has_id: 'drop', positive_amt: 'warn' },
    rows: ROWS,
    checked: 0,
    status: 'running',
  },
  intro: 'Six new payments enter an update. The table already holds two rows.',
  step,
  next: (s) =>
    s.status !== 'running'
      ? null
      : s.checked < s.rows.length
        ? { type: 'check' }
        : { type: 'commit' },
}

export const MACHINE = predictOnce(FLOW, {
  ask: (s) =>
    s.status !== 'running'
      ? null
      : {
          text: `has_id is ${s.actions.has_id}, positive_amt is ${s.actions.positive_amt}. How many of these six rows will be added to the table?`,
          options: ['0', '4', '5', '6'],
          answer: String(willAdd(s)),
          why: 'One fail rule that breaks adds nothing. Else drop rules remove rows and warn rules keep them.',
        },
  decides: (e, s) => {
    const r = s.rows[s.checked]
    return (
      e.type === 'commit' ||
      (e.type === 'check' && !!r && verdict(s.actions, r) === 'stops the update')
    )
  },
})

const CLAUSE: Record<Action, string[]> = {
  warn: [],
  drop: ['    ON VIOLATION DROP ROW'],
  fail: ['    ON VIOLATION FAIL UPDATE'],
}

/** At most 34 columns a line. */
export function code(actions: Record<Rule, Action>): string[] {
  return [
    'CREATE OR REFRESH STREAMING TABLE',
    '  silver_payments (',
    '  CONSTRAINT has_id EXPECT',
    `    (payment_id IS NOT NULL)${actions.has_id === 'warn' ? ',' : ''}`,
    ...CLAUSE[actions.has_id].map((l) => `${l},`),
    '  CONSTRAINT positive_amt EXPECT',
    '    (amount > 0)',
    ...CLAUSE[actions.positive_amt],
    ') AS SELECT *',
    'FROM STREAM bronze_payments;',
  ]
}
