// The model behind de2-modeling/04-slowly-changing-dimensions. Sources:
// https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/type-3/
// https://www.postgresql.org/docs/17/rangetypes.html (bounds, exclusion, btree_gist)
// https://www.postgresql.org/docs/17/sql-merge.html
// Dates are example days in 2026, as "MM-DD".
import type { Machine } from '../kit/sim'
import { row, table, type Case, type TableData } from './model-parts'
import { predictOnce } from './predict-once'

export const END = 'infinity'

export interface Version {
  key: number
  city: string
  from: string
  to: string
}

export interface Sale {
  key: number
  day: string
  amount: number
}

export interface ScdState {
  type: 1 | 2
  versions: readonly Version[]
  sales: readonly Sale[]
  moved: boolean
  guarded: boolean
  asked: boolean
}

export type ScdEvent = { type: 'sale' | 'move' | 'report' | 'overlap' | 'guard' }

export const MOVE_DAY = '06-10'
const DAYS = ['06-02', '06-20', '06-25']

/** The versions whose half-open range holds the day. */
export const asOf = (versions: readonly Version[], day: string) =>
  versions.filter((v) => day >= v.from && (v.to === END || day < v.to))

/** The report joins each sale to the dimension again, on the event date. */
export function byCity(s: ScdState): [string, number][] {
  const sums = new Map<string, number>()
  for (const sale of s.sales)
    for (const v of s.type === 1
      ? s.versions.filter((x) => x.key === sale.key)
      : asOf(s.versions, sale.day))
      sums.set(v.city, (sums.get(v.city) ?? 0) + sale.amount)
  return [...sums]
}

export const sold = (s: ScdState) => s.sales.reduce((a, x) => a + x.amount, 0)
export const shown = (s: ScdState) => byCity(s).reduce((a, [, v]) => a + v, 0)
export const overlaps = (s: ScdState) =>
  s.versions.some((a, i) =>
    s.versions.some(
      (b, k) =>
        i < k && a.from < (b.to === END ? '99' : b.to) && b.from < (a.to === END ? '99' : a.to),
    ),
  )

export function scdMachine(type: 1 | 2): Machine<ScdState, ScdEvent> {
  return {
    initial: {
      type,
      versions: [{ key: 1, city: 'Lyon', from: '01-01', to: END }],
      sales: [],
      moved: false,
      guarded: false,
      asked: false,
    },
    intro: `Customer 42 lives in Lyon. The dimension is type ${type}.`,
    step(s, e) {
      switch (e.type) {
        case 'sale': {
          const day = DAYS[s.sales.length]
          if (!day || (s.sales.length > 0 && !s.moved)) return null
          const matches = asOf(s.versions, day)
          if (matches.length > 1)
            return {
              state: s,
              note: `ERROR: duplicate key value violates unique constraint "fact_sales_pkey". The sale of ${day} matches ${matches.length} versions, so the join returns its sale_id more than once.`,
            }
          const key = matches[0]?.key ?? 0
          return {
            state: {
              ...s,
              sales: [...s.sales, { key, day, amount: s.sales.length ? 50 : 100 }],
              asked: false,
            },
            note:
              s.type === 1
                ? `The sale of ${day} finds the one row of customer 42 and stores key ${key}.`
                : `The sale of ${day} finds the version valid that day and stores key ${key}.`,
          }
        }
        case 'move': {
          if (s.moved) return null
          const versions =
            s.type === 1
              ? s.versions.map((v) => ({ ...v, city: 'Paris' }))
              : [
                  ...s.versions.map((v) => ({ ...v, to: MOVE_DAY })),
                  { key: 2, city: 'Paris', from: MOVE_DAY, to: END },
                ]
          return {
            state: { ...s, versions, moved: true, asked: false },
            note:
              s.type === 1
                ? 'Type 1 overwrites Lyon with Paris. The old city is gone.'
                : `In one transaction, row 1 is closed at ${MOVE_DAY} and row 2 starts there.`,
          }
        }
        case 'report': {
          if (s.sales.length === 0 || s.asked) return null
          const extra = shown(s) - sold(s)
          return {
            state: { ...s, asked: true },
            note: `The report shows ${byCity(s)
              .map(([c, v]) => `${c} ${v}`)
              .join(', ')}.${extra > 0 ? ` That is ${extra} more than was sold.` : ''}`,
          }
        }
        case 'overlap': {
          if (s.type === 1 || !s.moved || s.versions.length > 2) return null
          if (s.guarded)
            return {
              state: s,
              note: 'ERROR: conflicting key value violates exclusion constraint "no_overlap". The bad row is refused.',
            }
          return {
            state: {
              ...s,
              versions: [...s.versions, { key: 3, city: 'Nice', from: '06-01', to: END }],
              asked: false,
            },
            note: 'A rerun inserts a row from 06-01 with no check. Its range overlaps both others.',
          }
        }
        case 'guard': {
          if (s.type === 1 || s.guarded) return null
          if (overlaps(s))
            return {
              state: s,
              note: 'ERROR: could not create exclusion constraint "no_overlap". Overlapping rows must be fixed first; Reset to start clean.',
            }
          return {
            state: { ...s, guarded: true },
            note: 'The exclusion constraint is added. From now on overlapping ranges are refused.',
          }
        }
      }
    },
    next(s) {
      // No more sales can load over an overlap: the report shows the damage.
      if (overlaps(s)) return s.sales.length > 0 && !s.asked ? { type: 'report' } : null
      if (s.sales.length === 0) return { type: 'sale' }
      if (!s.moved) return { type: 'move' }
      if (s.sales.length === 1) return { type: 'sale' }
      if (!s.asked) return { type: 'report' }
      if (s.type === 2 && !s.guarded) return { type: 'guard' }
      return null
    },
  }
}

export const predicted = (type: 1 | 2) =>
  predictOnce(scdMachine(type), {
    ask: (s) => {
      if (s.asked || !s.moved || s.sales.length !== 2 || overlaps(s)) return null
      const lyon = byCity(s).find(([c]) => c === 'Lyon')?.[1] ?? 0
      return {
        text: 'how much will the report show for Lyon?',
        options: ['100', '0', '150'],
        answer: String(lyon),
        why:
          s.type === 1
            ? 'The only row now says Paris, so every sale counts there.'
            : 'The sale of 06-02 matches the version that was valid then.',
      }
    },
    decides: (e) => e.type === 'report',
    place: 'tables',
  })

export const machines = { 1: predicted(1), 2: predicted(2) }

export function scdTables(s: ScdState): TableData[] {
  const bad = overlaps(s)
  return [
    table(
      'dim_customer',
      ['key', 'city', 'from', 'to'],
      s.versions.map((v) =>
        row(
          [v.key, v.city, v.from, v.to === END ? '∞' : v.to],
          bad ? 'failed' : v.to === END && s.moved ? 'new' : undefined,
          bad ? 'overlaps' : v.to === END ? 'current' : 'closed',
        ),
      ),
    ),
    table(
      'fact_sales',
      ['day', 'key', 'amount'],
      s.sales.map((x) => row([x.day, x.key, x.amount])),
    ),
    ...(s.asked
      ? [
          table(
            'report: revenue by city',
            ['city', 'sum'],
            byCity(s).map((r) => row(r)),
          ),
        ]
      : []),
  ]
}

export const CODE: Record<1 | 2, string[]> = {
  1: ['UPDATE dim_customer', "  SET city = 'Paris'", '  WHERE customer_id = 42;'],
  2: [
    'BEGIN;',
    'UPDATE dim_customer',
    "  SET valid_to = '2026-06-10'",
    '  WHERE customer_id = 42',
    "  AND valid_to = 'infinity';",
    'INSERT INTO dim_customer ...;',
    'COMMIT;',
    'ALTER TABLE dim_customer ADD',
    '  CONSTRAINT no_overlap EXCLUDE',
    '  USING gist (customer_id WITH =,',
    '  daterange(valid_from,',
    '    valid_to) WITH &&);',
  ],
}

export const lines = (type: 1 | 2, event: string | undefined): number[] => {
  if (event === 'move') return type === 1 ? [0, 1, 2] : [0, 1, 2, 3, 4, 5, 6]
  return event === 'guard' ? [7, 8, 9, 10, 11] : []
}

// Small views for the Learn steps.

export type ScdType = '1' | '2' | '3'

export function types(t: ScdType): Case {
  if (t === '1')
    return {
      code: ['UPDATE dim_merchant', "  SET city = 'Ghent'", '  WHERE merchant_id = 8;'],
      tables: [
        table(
          'dim_merchant',
          ['key', 'merchant', 'city'],
          [row([1, 8, 'Ghent'], 'new', 'overwritten')],
        ),
      ],
      note: 'One row, and no trace of the old city.',
    }
  if (t === '2')
    return {
      code: [
        '-- close row 1, add row 2',
        'UPDATE ... SET valid_to = ...;',
        'INSERT ... VALUES (8, ...);',
      ],
      tables: [
        table(
          'dim_merchant',
          ['key', 'merchant', 'city'],
          [row([1, 8, 'Turin'], 'stale', 'closed'), row([2, 8, 'Ghent'], 'new', 'current')],
        ),
      ],
      note: 'Two rows. Each sale points to the one that was true at the time.',
    }
  return {
    code: [
      'UPDATE dim_merchant',
      '  SET previous_city = city,',
      "      city = 'Ghent'",
      '  WHERE merchant_id = 8;',
    ],
    tables: [
      table(
        'dim_merchant',
        ['key', 'merchant', 'city', 'previous_city'],
        [row([1, 8, 'Ghent', 'Turin'], 'new', 'updated')],
      ),
    ],
    note: 'Old and new side by side. A second move loses Turin.',
  }
}

export type Bound = 'half' | 'closed'

export function boundary(b: Bound): Case {
  const day = '03-15'
  const versions: Version[] = [
    { key: 5, city: 'Basic', from: '01-01', to: day },
    { key: 6, city: 'Gold', from: day, to: END },
  ]
  const hit = versions.filter((v) =>
    b === 'half' ? asOf([v], day).length > 0 : day >= v.from && (v.to === END || day <= v.to),
  )
  return {
    code:
      b === 'half'
        ? [
            '-- merchant plan on 03-15',
            'ON s.sold_on >= d.valid_from',
            'AND s.sold_on < d.valid_to',
          ]
        : ['-- merchant plan on 03-15', 'ON s.sold_on BETWEEN', '  d.valid_from AND d.valid_to'],
    tables: [
      table(
        'dim_merchant',
        ['key', 'plan', 'from', 'to'],
        versions.map((v) =>
          row(
            [v.key, v.city, v.from, v.to === END ? '∞' : v.to],
            hit.includes(v) ? 'active' : undefined,
            hit.includes(v) ? 'matches' : undefined,
          ),
        ),
      ),
    ],
    note:
      hit.length === 1
        ? 'One match: the new plan starts that day.'
        : 'Two matches for one sale, so it is counted twice.',
  }
}

export interface MergeState {
  step: 'start' | 'closed' | 'inserted' | 'done' | 'undone'
}

export type MergeEvent = { type: 'close' | 'insert' | 'commit' | 'rollback' }

export const merge: Machine<MergeState, MergeEvent> = {
  initial: { step: 'start' },
  intro: 'The load has run BEGIN. Watch what another session reads after each statement.',
  step({ step }, e) {
    switch (e.type) {
      case 'close':
        return step === 'start'
          ? {
              state: { step: 'closed' },
              note: 'UPDATE closes the old row, but only inside the transaction. Readers still see it open.',
            }
          : null
      case 'insert':
        return step === 'closed'
          ? {
              state: { step: 'inserted' },
              note: 'INSERT adds the Paris row. Readers do not see it yet.',
            }
          : null
      case 'commit':
        return step === 'inserted'
          ? {
              state: { step: 'done' },
              note: 'COMMIT: both changes become visible at the same moment.',
            }
          : null
      case 'rollback':
        return step === 'closed' || step === 'inserted'
          ? {
              state: { step: 'undone' },
              note: 'ROLLBACK: the work is discarded. Readers never saw any of it.',
            }
          : null
    }
  },
  next: () => null,
}

const OLD: Version = { key: 1, city: 'Lyon', from: '01-01', to: END }
const CLOSED: Version = { ...OLD, to: MOVE_DAY }
const FRESH: Version = { key: 2, city: 'Paris', from: MOVE_DAY, to: END }

/** What another session reads: committed rows only. */
export const visible = ({ step }: MergeState): Version[] =>
  step === 'done' ? [CLOSED, FRESH] : [OLD]

/** What the load itself reads inside its transaction. */
export const inside = ({ step }: MergeState): Version[] =>
  step === 'closed' ? [CLOSED] : step === 'inserted' || step === 'done' ? [CLOSED, FRESH] : [OLD]

export const mergeTables = (s: MergeState): TableData[] =>
  (
    [
      ['what the load sees', inside(s)],
      ['what readers see', visible(s)],
    ] as const
  ).map(([name, rows]) =>
    table(
      name,
      ['key', 'city', 'to'],
      rows.map((v) => row([v.key, v.city, v.to === END ? '∞' : v.to])),
    ),
  )
