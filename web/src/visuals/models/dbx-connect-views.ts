// Data and mechanisms for the small views of the Lakeflow Connect lesson. Checked against
// https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/ (components of the database
// connectors), https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/sql-server-overview,
// https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/scd (history tracking,
// __START_AT and __END_AT) and
// https://docs.databricks.com/aws/en/query-federation/postgresql (what is pushed down: filters,
// aggregates and limits yes, window functions no). Row counts are examples.
//
// SQL Server also has a newer setup, integrated CDC, with one pipeline and no gateway; the view
// shows the gateway-based one that the lesson teaches.
import type { Machine } from '../kit/sim'

/** Learn step 1: who does which chore. */
export const CHORES = [
  'choose source and target',
  'sign in to the source',
  'remember what was loaded',
  'try again after an error',
  'add new columns',
] as const
export type Chore = (typeof CHORES)[number]
export const WAYS = {
  managed: {
    label: 'Managed HubSpot connector',
    yours: ['choose source and target'],
    note: 'You fill in a form or a short config, and Databricks runs the rest.',
  },
  loader: {
    label: 'Auto Loader on files',
    yours: ['choose source and target', 'sign in to the source', 'try again after an error'],
    note: 'Auto Loader remembers the files and follows new columns. Access to the folder and retries of the job are yours to set up.',
  },
  python: {
    label: 'Python that calls an API',
    yours: [...CHORES],
    note: 'All of it is your code, and your team keeps it working when the API changes.',
  },
} as const satisfies Record<string, { label: string; yours: readonly Chore[]; note: string }>
export type Way = keyof typeof WAYS

/** Learn step 2: order 7 changes in SQL Server and travels to the streaming table. */
export const STATUS = ['new', 'paid', 'packed', 'shipped'] as const
export interface CdcState {
  /** Index in STATUS of the row in each place; the table can be behind the source. */
  source: number
  staged: number
  table: number
  gateway: boolean
}
export type CdcEvent = { type: 'change' } | { type: 'run' } | { type: 'gateway' }
export const CDC: Machine<CdcState, CdcEvent> = {
  initial: { source: 0, staged: 0, table: 0, gateway: true },
  intro: 'Order 7 is new, in SQL Server and in the streaming table. Change it in SQL Server.',
  step: (s, event) => {
    switch (event.type) {
      case 'change': {
        if (s.source === STATUS.length - 1) return null
        const source = s.source + 1
        return s.gateway
          ? {
              state: { ...s, source, staged: source },
              note: `The gateway reads the change from the log and puts it in the staging volume. The table does not know yet that order 7 is ${STATUS[source]}.`,
            }
          : {
              state: { ...s, source },
              note: 'The change is in the log of SQL Server, and nobody reads it. The log does not keep changes for ever.',
            }
      }
      case 'run':
        if (s.staged === s.table)
          return s.source === s.staged
            ? null
            : { state: s, note: 'The pipeline runs and finds nothing new in the volume.' }
        return {
          state: { ...s, table: s.staged },
          note: `The pipeline runs on serverless and applies the staged changes. Order 7 is now ${STATUS[s.staged]} in the table.`,
        }
      case 'gateway':
        return s.gateway
          ? {
              state: { ...s, gateway: false },
              note: 'The gateway is stopped. Changes in SQL Server are no longer picked up.',
            }
          : {
              state: { ...s, gateway: true, staged: s.source },
              note:
                s.source === s.staged
                  ? 'The gateway runs again. It missed nothing.'
                  : 'The gateway runs again and reads the changes that are still in the log.',
            }
    }
  },
  next: () => null,
}

/** Learn step 3: one customer who moves, without and with history. */
export interface Version {
  city: string
  from: string
  /** null: the current version. */
  until: string | null
}
export interface ScdState {
  history: boolean
  moves: number
  gone: boolean
  rows: readonly Version[]
}
export type ScdEvent = { type: 'move' } | { type: 'delete' }
const CITIES = ['Hanoi', 'Hue', 'Da Nang'] as const
const DATES = ['2026-01-10', '2026-04-02', '2026-09-15'] as const
const DELETED = '2026-11-30'
const close = (rows: readonly Version[], date: string) =>
  rows.map((r) => (r.until === null ? { ...r, until: date } : r))
export const scd = (history: boolean): Machine<ScdState, ScdEvent> => ({
  initial: {
    history,
    moves: 0,
    gone: false,
    rows: [{ city: CITIES[0], from: DATES[0], until: null }],
  },
  intro: `Customer 42 lives in Hanoi. History tracking is ${history ? 'on' : 'off'}.`,
  step: (s, event) => {
    if (s.gone) return null
    if (event.type === 'delete')
      return {
        state: { ...s, gone: true, rows: history ? close(s.rows, DELETED) : [] },
        note: history
          ? 'The customer is deleted in the source. The last version is closed, and all versions stay.'
          : 'The customer is deleted in the source, and the row is deleted here too.',
      }
    const moves = s.moves + 1
    const city = CITIES[moves]
    const date = DATES[moves]
    if (city === undefined || date === undefined) return null
    const next = { city, from: date, until: null }
    return {
      state: { ...s, moves, rows: history ? [...close(s.rows, date), next] : [next] },
      note: history
        ? `The old row is closed and a new one is added. A query for today has to pick the row without an end.`
        : `The row is overwritten. Nothing here says that the customer lived in ${s.rows[0]?.city}.`,
    }
  },
  next: () => null,
})

/** Learn step 4: what a foreign catalog sends to PostgreSQL, and what comes back. */
export const TOTAL_ROWS = 2_000_000
export const QUERIES = {
  filter: {
    label: 'One day of orders',
    yours: ['SELECT order_id, amount', 'FROM erp.sales.orders', "WHERE day = '2026-12-20'"],
    sent: "SELECT order_id, amount FROM sales.orders WHERE day = '2026-12-20'",
    rows: 4_000,
    note: 'The filter runs in PostgreSQL, so only the rows of that day travel.',
  },
  group: {
    label: 'Orders per country',
    yours: ['SELECT country, count(*)', 'FROM erp.sales.orders', 'GROUP BY country'],
    sent: 'SELECT country, count(*) FROM sales.orders GROUP BY country',
    rows: 40,
    note: 'PostgreSQL counts, and only the counts travel. The work is done by the source database.',
  },
  window: {
    label: 'Rank per customer',
    yours: [
      'SELECT order_id, rank() OVER (',
      '  PARTITION BY customer_id',
      '  ORDER BY amount DESC)',
      'FROM erp.sales.orders',
    ],
    sent: 'SELECT order_id, customer_id, amount FROM sales.orders',
    rows: TOTAL_ROWS,
    note: 'Window functions are not pushed down. Every row travels, and Databricks ranks them.',
  },
} as const
export type QueryId = keyof typeof QUERIES
