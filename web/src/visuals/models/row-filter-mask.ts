// A row filter and a column mask evaluated for the person who queries, row by row. Checked
// against https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
// (SQL functions run at query time; rows where the filter returns FALSE are excluded; a mask
// returns the original or a masked value; one row filter per table, one mask per column).
// The engine may evaluate rows in any order and in parallel; the model takes them one by one.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export const ROWS = [
  { id: 1, email: 'kim@x.io', region: 'EU' },
  { id: 2, email: 'raj@x.io', region: 'US' },
  { id: 3, email: 'eva@x.io', region: 'EU' },
  { id: 4, email: 'sam@x.io', region: 'APAC' },
] as const

export type Reader = 'admin' | 'eu' | 'us' | 'sales'

export const GROUP: Record<Reader, string> = {
  admin: 'admins',
  eu: 'eu_analysts',
  us: 'us_analysts',
  sales: 'sales_team',
}

export interface FilterState {
  reader: Reader
  filter: boolean
  mask: boolean
  /** Rows evaluated so far. */
  done: number
}

export type FilterEvent =
  { type: 'reader'; reader: Reader } | { type: 'filter' } | { type: 'mask' } | { type: 'row' }

export interface Evaluated {
  id: number
  region: string
  /** What the filter found, or null without a filter. */
  admin: boolean | null
  inRegion: boolean | null
  keep: boolean
  /** The email this reader gets; null when the row is left out. */
  email: string | null
}

export function evaluate(s: FilterState, index: number): Evaluated | null {
  const row = ROWS[index]
  if (!row) return null
  const admin = GROUP[s.reader] === 'admins'
  const inRegion = GROUP[s.reader] === `${row.region.toLowerCase()}_analysts`
  const keep = !s.filter || admin || inRegion
  return {
    id: row.id,
    region: row.region,
    admin: s.filter ? admin : null,
    inRegion: s.filter ? inRegion : null,
    keep,
    email: !keep ? null : !s.mask || admin ? row.email : '***',
  }
}

export const evaluated = (s: FilterState): Evaluated[] =>
  ROWS.slice(0, s.done).flatMap((_, i) => evaluate(s, i) ?? [])
export const returned = (s: FilterState) => ROWS.filter((_, i) => evaluate(s, i)?.keep).length

function step(s: FilterState, e: FilterEvent): Outcome<FilterState> | null {
  if (e.type === 'reader')
    return e.reader === s.reader
      ? null
      : {
          state: { ...s, reader: e.reader, done: 0 },
          note: `The same query, now run by a member of ${GROUP[e.reader]}.`,
        }
  if (e.type === 'filter')
    return {
      state: { ...s, filter: !s.filter, done: 0 },
      note: s.filter
        ? 'DROP ROW FILTER: every reader with SELECT now gets every row. Run the query again.'
        : 'SET ROW FILTER: the function now runs for each row. Run the query again.',
    }
  if (e.type === 'mask')
    return {
      state: { ...s, mask: !s.mask, done: 0 },
      note: s.mask
        ? 'DROP MASK: every reader with SELECT now sees real emails. Run the query again.'
        : 'SET MASK: the function now runs for each email returned. Run the query again.',
    }
  const r = evaluate(s, s.done)
  if (!r) return null
  const filter = !s.filter
    ? 'No row filter: the row stays.'
    : r.admin
      ? `region_f('${r.region}'): admins, so true.`
      : `region_f('${r.region}'): ${r.inRegion ? `in ${r.region.toLowerCase()}_analysts, so true` : 'not admins and not in that region group, so false'}.`
  const mask = !r.keep
    ? ' The row is left out, so no mask is needed.'
    : !s.mask
      ? ''
      : r.admin === true || GROUP[s.reader] === 'admins'
        ? ' email_m returns the real email.'
        : " email_m returns '***'."
  return { state: { ...s, done: s.done + 1 }, note: `Row ${r.id}. ${filter}${mask}` }
}

const RAW: Machine<FilterState, FilterEvent> = {
  initial: { reader: 'eu', filter: true, mask: true, done: 0 },
  intro: 'customers has a row filter on region and a mask on email. Press Forward to run SELECT *.',
  step,
  next: (s) => (s.done < ROWS.length ? { type: 'row' } : null),
}

export const MACHINE = predictOnce(RAW, {
  ask: (s) =>
    s.done < ROWS.length
      ? {
          text: `How many of the ${ROWS.length} rows does a member of ${GROUP[s.reader]} get?`,
          options: ['0', '1', '2', '4'],
          answer: String(returned(s)),
          why: s.filter
            ? 'The filter is asked about each row, for the person who runs the query.'
            : 'No filter is bound, so every row stays. A mask never removes rows.',
        }
      : null,
  decides: (e, s) => e.type === 'row' && s.done === ROWS.length - 1,
})

export const code = (s: FilterState): string[] => [
  'CREATE FUNCTION region_f(r STRING)',
  'RETURN',
  " is_account_group_member('admins')",
  ' OR is_account_group_member(',
  "      lower(r) || '_analysts');",
  'CREATE FUNCTION email_m(e STRING)',
  'RETURN CASE WHEN',
  " is_account_group_member('admins')",
  " THEN e ELSE '***' END;",
  'ALTER TABLE customers',
  ...(s.filter ? ['  SET ROW FILTER region_f', '  ON (region);'] : ['  DROP ROW FILTER;']),
  'ALTER TABLE customers ALTER COLUMN',
  s.mask ? '  email SET MASK email_m;' : '  email DROP MASK;',
]
