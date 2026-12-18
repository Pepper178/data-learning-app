// Picking a gold object in Unity Catalog. From the Databricks docs: a view stores only its
// query and runs it on every read; a materialized view stores results and refreshes, often
// incrementally; a streaming table processes only new rows from an append-style source on each
// refresh; a table holds whatever a job writes into it. "Fit" is a teaching judgement.
export type Need = 'dashboard' | 'live' | 'feed'
export type GoldObject = 'view' | 'mv' | 'st' | 'table'
export type Verdict = 'good fit' | 'works, not ideal' | 'does not fit'

export const NEEDS: Record<Need, string> = {
  dashboard:
    'A dashboard runs the same heavy daily totals 300 times a day; hourly freshness is fine',
  live: 'Analysts want a renamed, filtered slice of silver that is always current',
  feed: 'Partner event files land all day and must be appended to a gold feed hourly',
}

export const OBJECTS: Record<GoldObject, string> = {
  view: 'View',
  mv: 'Materialized view',
  st: 'Streaming table',
  table: 'Table written by a job',
}

const FIT: Record<Need, Record<GoldObject, [Verdict, string]>> = {
  dashboard: {
    mv: [
      'good fit',
      'Results are stored and refreshed, often incrementally, so 300 reads cost little',
    ],
    view: ['works, not ideal', 'Each of the 300 reads runs the heavy query again'],
    st: [
      'does not fit',
      'Daily totals change as rows arrive; a streaming table only appends new rows',
    ],
    table: ['works, not ideal', 'It works, but you write and schedule the refresh job yourself'],
  },
  live: {
    view: ['good fit', 'A view stores only the query, so every read sees current silver'],
    mv: ['works, not ideal', 'Readers see the data as of the last refresh, not live'],
    st: ['does not fit', 'A rename and filter of a table is not a stream of new rows'],
    table: ['works, not ideal', 'A copy goes stale and doubles storage'],
  },
  feed: {
    st: ['good fit', 'Each refresh reads only new files and appends them'],
    mv: [
      'works, not ideal',
      'It can work, but a full recompute may be chosen when the query is not incremental',
    ],
    view: ['does not fit', 'A view stores no data and would read every file on each query'],
    table: ['works, not ideal', 'You must write and track the incremental load yourself'],
  },
}

export function judge(n: Need, o: GoldObject): { verdict: Verdict; why: string } {
  const [verdict, why] = FIT[n][o]
  return { verdict, why }
}

export function code(o: GoldObject): string[] {
  if (o === 'view')
    return [
      'CREATE OR REPLACE VIEW',
      '  main.gold.orders_eu AS',
      'SELECT order_id,',
      '  amount AS amount_eur',
      'FROM main.silver.orders',
      "WHERE region = 'EU';",
    ]
  if (o === 'mv')
    return [
      'CREATE OR REPLACE MATERIALIZED',
      '  VIEW main.gold.daily_sales',
      "  SCHEDULE CRON '0 0 * * * ?' AS",
      'SELECT order_day,',
      '  sum(amount) AS sales',
      'FROM main.silver.orders',
      'GROUP BY order_day;',
    ]
  if (o === 'st')
    return [
      'CREATE OR REFRESH STREAMING TABLE',
      '  main.gold.partner_events',
      '  SCHEDULE EVERY 1 HOUR AS',
      'SELECT * FROM STREAM read_files(',
      "  '/Volumes/main/raw/partner/',",
      "  format => 'json');",
    ]
  return [
    '-- a job task runs this each hour',
    'INSERT OVERWRITE',
    '  main.gold.daily_sales',
    'SELECT order_day,',
    '  sum(amount) AS sales',
    'FROM main.silver.orders',
    'GROUP BY order_day;',
  ]
}
