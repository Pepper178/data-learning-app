// Data for the small views of the lesson on Delta Lake and Unity Catalog. Checked against
// https://github.com/delta-io/delta/blob/master/PROTOCOL.md (add and remove actions, deletion
// vectors), https://docs.databricks.com/aws/en/delta/history (TIMESTAMP AS OF, retention),
// https://docs.databricks.com/aws/en/delta/vacuum and
// https://docs.databricks.com/aws/en/tables/managed (drop and recovery). Example values.

export interface JsonCommit {
  adds: readonly string[]
  removes: readonly string[]
}
/** Three commits of orders; the third one compacts two small files into one. */
export const COMMITS: readonly JsonCommit[] = [
  { adds: ['part-0001', 'part-0002'], removes: [] },
  { adds: ['part-0003'], removes: [] },
  { adds: ['part-0004'], removes: ['part-0002', 'part-0003'] },
]
export function liveAt(version: number): string[] {
  let live: string[] = []
  for (const c of COMMITS.slice(0, version + 1))
    live = [...live.filter((f) => !c.removes.includes(f)), ...c.adds]
  return live
}
export const commitName = (v: number) => `${String(v).padStart(20, '0')}.json`
export function commitJson(v: number): string[] {
  const c = COMMITS[v]
  if (!c) return []
  return [
    ...c.removes.map((f) => `{"remove": {"path": "${f}"}}`),
    ...c.adds.map((f) => `{"add": {"path": "${f}"}}`),
  ]
}

/** One changed row in a file of 1,000: what the commit holds with and without vectors. */
export const UPDATE = {
  off: {
    files: [
      { name: 'part-0007', text: '1,000 rows', use: 'old' },
      { name: 'part-0009', text: '1,000 rows, 1 of them changed', use: 'new' },
    ],
    written: 1000,
    note: 'Without deletion vectors, one changed row costs a new copy of its whole file: 1,000 rows are written.',
  },
  on: {
    files: [
      { name: 'part-0007', text: '1,000 rows, still in the table', use: 'live' },
      { name: 'deletion vector', text: 'row 412 of part-0007 is deleted', use: 'new' },
      { name: 'part-0009', text: '1 row, the changed one', use: 'new' },
    ],
    written: 1,
    note: 'With deletion vectors, the old row is only marked as deleted and the changed row goes to a small new file. Readers skip the marked row.',
  },
} as const

/** Commit times in minutes after midnight. */
export const TIMES = [490, 565, 640, 725] as const
export const clock = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
/** The newest version committed at or before the time. */
export const versionAt = (minutes: number) => TIMES.filter((t) => t <= minutes).length - 1

/** Files that left the table some days ago. */
export const REMOVED = [
  { name: 'part-0011', days: 3 },
  { name: 'part-0008', days: 12 },
  { name: 'part-0005', days: 25 },
] as const

export type ObjectId = 'orders' | 'prices' | 'uploads'
export const OBJECTS: Record<
  ObjectId,
  { label: string; path: [string, string, string]; kind: string; files: string; drop: string }
> = {
  orders: {
    label: 'main.sales.orders',
    path: ['main', 'sales', 'orders'],
    kind: 'managed table',
    files: 'Unity Catalog picks the folder',
    drop: 'DROP TABLE: UNDROP works for 7 days by default. After that, the files are deleted.',
  },
  prices: {
    label: 'main.sales.partner_prices',
    path: ['main', 'sales', 'partner_prices'],
    kind: 'external table',
    files: 's3://partner-bucket/prices/',
    drop: 'DROP TABLE removes the name and the grants. The files stay at the path until you delete them.',
  },
  uploads: {
    label: 'main.raw.uploads',
    path: ['main', 'raw', 'uploads'],
    kind: 'managed volume, for files that are not tables',
    files: 'Unity Catalog picks the folder',
    drop: 'DROP VOLUME: UNDROP works for 7 days by default. After that, the files are deleted.',
  },
}
