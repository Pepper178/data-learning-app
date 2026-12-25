// How a query on an Iceberg table decides which data files to open. Checked against
// https://iceberg.apache.org/spec/ ("Scan Planning", "Manifest Lists", "Partition Evolution"),
// https://iceberg.apache.org/docs/latest/partitioning/ and
// https://iceberg.apache.org/docs/latest/spark-procedures/ (rewrite_data_files writes with the
// current partition spec: output-spec-id; it sorts only with strategy => 'sort').
//
// Simplified on purpose: 12 rows a day, 4 rows in a full file, one manifest per write, and
// short names. The manifest list stores each manifest's partition range; it is drawn in the
// title of the manifest.
import { predictOnce } from './predict-once'

export interface Event {
  hour: number
  user: number
}
export type Spec = 'days' | 'hours'
export interface DataFile {
  name: string
  /** The hour of its partition under the hours spec; null when the partition is a day. */
  hour: number | null
  rows: readonly Event[]
}
export interface Manifest {
  name: string
  day: number
  spec: Spec
  sorted: boolean
  files: readonly DataFile[]
}
export type QueryId = 'day-user' | 'hour' | 'user' | 'cast'

/** What a query lets Iceberg compare with metadata. null: nothing usable. */
interface Filter {
  day: number | null
  hour: number | null
  user: number | null
  sql: readonly string[]
  /** The rows it really wants, whatever can be pruned. */
  wants: (day: number, e: Event) => boolean
}

export const QUERIES: Record<QueryId, Filter> = {
  'day-user': {
    day: 5,
    hour: null,
    user: 42,
    sql: [
      "WHERE event_time >= '2026-12-05'",
      "  AND event_time < '2026-12-06'",
      '  AND user_id = 42;',
    ],
    wants: (day, e) => day === 5 && e.user === 42,
  },
  hour: {
    day: 5,
    hour: 14,
    user: null,
    sql: [
      'WHERE event_time >=',
      "    '2026-12-05 14:00'",
      '  AND event_time <',
      "    '2026-12-05 15:00';",
    ],
    wants: (day, e) => day === 5 && e.hour === 14,
  },
  user: {
    day: null,
    hour: null,
    user: 42,
    sql: ['WHERE user_id = 42;'],
    wants: (_, e) => e.user === 42,
  },
  cast: {
    day: null,
    hour: null,
    user: null,
    sql: ['WHERE CAST(event_time AS string)', "  LIKE '2026-12-05%';"],
    wants: (day) => day === 5,
  },
}

export interface PruneState {
  query: QueryId
  spec: Spec
  sorted: boolean
  manifests: readonly Manifest[]
  /** 0: not started, 1: manifest list read, 2: manifests read, 3: data files read. */
  stage: 0 | 1 | 2 | 3
}
export type PruneEvent =
  | { type: 'scan' }
  | { type: 'ask'; query: QueryId }
  | { type: 'sort' }
  | { type: 'hours' }
  | { type: 'rewrite' }
  | { type: 'write' }

// Events arrive in no order: every file of a day spans all its hours and most user ids.
const ARRIVED: readonly (readonly [hour: number, user: number])[] = [
  [9, 3],
  [14, 88],
  [20, 51],
  [9, 64],
  [20, 7],
  [14, 42],
  [9, 93],
  [14, 29],
  [20, 38],
  [9, 12],
  [20, 96],
  [14, 71],
]
const ROWS_PER_FILE = 4

/** 4 Dec has other users, so user 42 is not among them. */
const eventsOf = (day: number): Event[] =>
  ARRIVED.map(([hour, user]) => ({ hour, user: day === 4 ? user + 1 : user }))

export function layOut(day: number, spec: Spec, sorted: boolean, version = ''): Manifest {
  const rows = eventsOf(day)
  if (sorted) rows.sort((a, b) => a.user - b.user)
  const hours =
    spec === 'days' ? [null] : [...new Set(rows.map((r) => r.hour))].sort((a, b) => a - b)
  const files = hours.flatMap((hour) => {
    const part = hour === null ? rows : rows.filter((r) => r.hour === hour)
    return Array.from({ length: Math.ceil(part.length / ROWS_PER_FILE) }, (_, i) => ({
      hour,
      rows: part.slice(i * ROWS_PER_FILE, (i + 1) * ROWS_PER_FILE),
    }))
  })
  return {
    name: `m-${day}${version}.avro`,
    day,
    spec,
    sorted,
    files: files.map((f, i) => ({ ...f, name: `d${day}${version}-${i + 1}` })),
  }
}

export const range = (values: readonly number[]): [min: number, max: number] => [
  Math.min(...values),
  Math.max(...values),
]
const outside = (value: number, [min, max]: [number, number]) => value < min || value > max

/** The manifest list knows only the partition range of a manifest. */
export function manifestMayMatch(m: Manifest, query: QueryId): boolean {
  const { day, hour } = QUERIES[query]
  if (day !== null && m.day !== day) return false
  return (
    m.spec === 'days' ||
    hour === null ||
    !outside(hour, range(m.files.flatMap((f) => (f.hour === null ? [] : [f.hour]))))
  )
}

export type Verdict = 'open' | 'partition' | 'time' | 'user'

/** A manifest entry knows the partition and the min and max of every column. */
export function judge(m: Manifest, f: DataFile, query: QueryId): Verdict {
  const { day, hour, user } = QUERIES[query]
  if (day !== null && m.day !== day) return 'partition'
  if (hour !== null && f.hour !== null && f.hour !== hour) return 'partition'
  if (hour !== null && outside(hour, range(f.rows.map((r) => r.hour)))) return 'time'
  if (user !== null && outside(user, range(f.rows.map((r) => r.user)))) return 'user'
  return 'open'
}

export const matches = (m: Manifest, f: DataFile, query: QueryId): number =>
  f.rows.filter((r) => QUERIES[query].wants(m.day, r)).length

export const toRead = (s: PruneState): Manifest[] =>
  s.manifests.filter((m) => manifestMayMatch(m, s.query))
export const toOpen = (s: PruneState): { m: Manifest; f: DataFile }[] =>
  toRead(s).flatMap((m) =>
    m.files.flatMap((f) => (judge(m, f, s.query) === 'open' ? [{ m, f }] : [])),
  )
export const allFiles = (s: PruneState): number =>
  s.manifests.reduce((n, m) => n + m.files.length, 0)
export const found = (s: PruneState): number =>
  toOpen(s).reduce((n, { m, f }) => n + matches(m, f, s.query), 0)

const files = (n: number) => `${n} file${n === 1 ? '' : 's'}`

function scan(s: PruneState) {
  const read = toRead(s)
  const listed = read.reduce((n, m) => n + m.files.length, 0)
  const open = toOpen(s).length
  if (s.stage === 0) {
    const skipped = s.manifests.length - read.length
    return {
      state: { ...s, stage: 1 as const },
      note:
        `The manifest list holds the partition range of each of the ${s.manifests.length} manifests. ` +
        (skipped > 0
          ? `${skipped} cannot hold a matching day, so ${skipped === 1 ? 'it is' : 'they are'} not even read.`
          : s.query === 'cast'
            ? 'The filter is on a CAST, not on event_time, so Iceberg cannot compare it with any partition.'
            : 'The filter says nothing about event_time, so all of them must be read.'),
    }
  }
  if (s.stage === 1)
    return {
      state: { ...s, stage: 2 as const },
      note:
        open === listed
          ? `Every one of the ${files(listed)} may hold a match, so none can be skipped. The min and max say what is possible, not what is there.`
          : `The manifests list ${files(listed)}. For ${listed - open} of them the partition or the min and max prove that no row can match. ${open} must be opened.`,
    }
  if (s.stage === 2) {
    const wasted = toOpen(s).filter(({ m, f }) => matches(m, f, s.query) === 0).length
    const rows = found(s)
    return {
      state: { ...s, stage: 3 as const },
      note:
        `The query opens ${files(open)} of ${allFiles(s)} and returns ${rows} row${rows === 1 ? '' : 's'}.` +
        (wasted > 0
          ? ` ${wasted} of the files held no match: the value was inside their range, but not among their rows.`
          : ''),
    }
  }
  return null
}

const DEC_5 = 5
const DEC_6 = 6
const written = (s: PruneState, day: number) => s.manifests.find((m) => m.day === day)

function step(s: PruneState, event: PruneEvent) {
  switch (event.type) {
    case 'scan':
      return scan(s)
    case 'ask':
      if (event.query === s.query) return null
      return {
        state: { ...s, query: event.query, stage: 0 as const },
        note: 'A new query on the same table. Step forward to plan it.',
      }
    case 'sort':
      if (s.sorted) return null
      return {
        state: { ...s, sorted: true, stage: 0 as const },
        note: 'Only metadata changes: the next write will sort its rows by user_id. The files that exist stay as they are.',
      }
    case 'hours':
      if (s.spec === 'hours') return null
      return {
        state: { ...s, spec: 'hours' as const, stage: 0 as const },
        note: 'Only metadata changes: new files get a partition per hour. The files that exist keep their daily partitions.',
      }
    case 'rewrite': {
      const old = written(s, DEC_5)
      if (!old || (old.spec === s.spec && old.sorted === s.sorted)) return null
      const version = `${old.name.slice(3, -5)}b`
      return {
        state: {
          ...s,
          stage: 0 as const,
          manifests: s.manifests.map((m) =>
            m === old ? layOut(DEC_5, s.spec, s.sorted, version) : m,
          ),
        },
        note: `rewrite_data_files${s.sorted ? " with strategy => 'sort'" : ''} writes 5 Dec again with the current settings: a partition per ${s.spec === 'days' ? 'day' : 'hour'}, ${s.sorted ? 'sorted by user_id' : 'not sorted'}. Look at the new ranges.`,
      }
    }
    case 'write':
      if (written(s, DEC_6)) return null
      return {
        state: {
          ...s,
          stage: 0 as const,
          manifests: [...s.manifests, layOut(DEC_6, s.spec, s.sorted)],
        },
        note: `The rows of 6 Dec are written with the current settings: a partition per ${s.spec === 'days' ? 'day' : 'hour'}, ${s.sorted ? 'sorted by user_id' : 'not sorted'}.`,
      }
  }
}

export const MACHINE = predictOnce<PruneState, PruneEvent>(
  {
    initial: {
      query: 'day-user',
      spec: 'days',
      sorted: false,
      manifests: [layOut(4, 'days', false), layOut(DEC_5, 'days', false)],
      stage: 0,
    },
    intro:
      'The clickstream table, partitioned by days(event_time). Each manifest lists its data files with their partition and their min and max. Step forward to plan the query.',
    step,
    next: (s): PruneEvent | null => {
      if (s.stage < 3) return { type: 'scan' }
      if (!s.sorted) return { type: 'sort' }
      return step(s, { type: 'rewrite' }) ? { type: 'rewrite' } : null
    },
  },
  {
    ask: (s, after) => {
      const planned = s.stage === 1 && after({ type: 'scan' })
      if (!planned) return null
      const listed = toRead(s).reduce((n, m) => n + m.files.length, 0)
      const answer = toOpen(planned).length
      const options = [...new Set([1, Math.ceil(listed / 2), listed, answer])]
      return {
        text: `the manifests that are left list ${files(listed)}. How many must be opened?`,
        options: options.sort((a, b) => a - b).map(files),
        answer: files(answer),
        why: 'A file is skipped only if its partition or its min and max prove that no row can match.',
      }
    },
    decides: (event, s) => event.type === 'scan' && s.stage === 1,
  },
)

/** Table settings, the query, and the lines the last event ran. */
export function code(
  s: PruneState,
  event: { type: string } | null,
): { lines: string[]; current: number[] } {
  const blocks: [string, readonly string[]][] = [
    ['', ['-- table settings now:']],
    ['hours', [`PARTITIONED BY (${s.spec}(event_time))`]],
    ['sort', [s.sorted ? 'WRITE ORDERED BY user_id' : 'WRITE UNORDERED']],
    ['scan', ['', 'SELECT * FROM clickstream', ...QUERIES[s.query].sql]],
  ]
  const lines: string[] = []
  const current: number[] = []
  for (const [type, text] of blocks) {
    if (event?.type === type) current.push(...text.flatMap((t, i) => (t ? [lines.length + i] : [])))
    lines.push(...text)
  }
  return { lines, current }
}
