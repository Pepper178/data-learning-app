// Which files each maintenance job touches on a streaming table. Checked against
// https://iceberg.apache.org/docs/latest/maintenance/,
// https://iceberg.apache.org/docs/latest/spark-procedures/ (rewrite_data_files,
// expire_snapshots, remove_orphan_files, rewrite_manifests) and RemoveSnapshots at
// apache-iceberg-1.12.0.
//
// Simplified on purpose: 3 commits a day stand for one a minute, every commit adds one 2 MB
// file and one manifest, snapshot ids count up, and metadata.json and manifest lists are left
// out. Compaction joins the files of a day, because a file belongs to one partition.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export interface DataFile {
  name: string
  day: number
  mb: number
}
export interface Manifest {
  name: string
  files: readonly string[]
}
export interface Snapshot {
  id: number
  day: number
  manifests: readonly Manifest[]
}
export interface LakeState {
  day: number
  /** Oldest first; the last one is current. */
  snapshots: readonly Snapshot[]
  storage: readonly DataFile[]
  query: { snapshot: number; files: readonly string[]; state: 'running' | 'done' | 'failed' } | null
  nextManifest: number
}
export type LakeEvent =
  | { type: 'stream' }
  | { type: 'compact' }
  | { type: 'expire' }
  | { type: 'expire-all' }
  | { type: 'orphans' }
  | { type: 'manifests' }
  | { type: 'start-query' }
  | { type: 'finish-query' }

export const SMALL_MB = 2
export const COMMITS = 3
export const KEEP_DAYS = 1
export const ORPHAN_DAYS = 3
const LAST_DAY = 6

export const currentSnapshot = (s: LakeState): Snapshot => {
  const last = s.snapshots.at(-1)
  if (!last) throw new Error('No snapshot')
  return last
}
export const filesOf = (x: Snapshot): string[] => x.manifests.flatMap((m) => m.files)

export type Use = 'current' | 'old' | 'orphan'
export function useOf(s: LakeState, file: string): Use {
  if (filesOf(currentSnapshot(s)).includes(file)) return 'current'
  return s.snapshots.some((x) => filesOf(x).includes(file)) ? 'old' : 'orphan'
}
export const filesBy = (s: LakeState, use: Use): DataFile[] =>
  s.storage.filter((f) => useOf(s, f.name) === use)
export const storageMb = (s: LakeState): number => s.storage.reduce((n, f) => n + f.mb, 0)

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
const nextId = (s: LakeState) => currentSnapshot(s).id + 1

function stream(s: LakeState) {
  const day = s.day + 1
  if (day > LAST_DAY) return null
  let state: LakeState = { ...s, day }
  for (let i = 1; i <= COMMITS; i++) {
    const file = { name: `d${day}-${i}`, day, mb: SMALL_MB }
    const manifest = { name: `m${state.nextManifest}`, files: [file.name] }
    state = {
      ...state,
      storage: [...state.storage, file],
      nextManifest: state.nextManifest + 1,
      snapshots: [
        ...state.snapshots,
        {
          id: nextId(state),
          day,
          manifests: [...currentSnapshot(state).manifests, manifest],
        },
      ],
    }
  }
  return {
    state,
    note: `Day ${day}: ${COMMITS} commits, and each adds one small file, one manifest and one snapshot.`,
  }
}

function compact(s: LakeState) {
  const current = currentSnapshot(s)
  const live = filesBy(s, 'current')
  const small = live.filter((f) => f.mb === SMALL_MB)
  if (small.length === 0) return null
  const replaced = new Set(small.map((f) => f.name))
  const added = [...new Set(small.map((f) => f.day))].map((day) => {
    const files = small.filter((f) => f.day === day)
    return { name: `big-${day}`, day, mb: files.reduce((n, f) => n + f.mb, 0) }
  })
  // A manifest whose files are all replaced is left out of the new snapshot.
  const kept = current.manifests.filter((m) => m.files.some((f) => !replaced.has(f)))
  const manifests = [
    ...kept.map((m) => ({ ...m, files: m.files.filter((f) => !replaced.has(f)) })),
    { name: `m${s.nextManifest}`, files: added.map((f) => f.name) },
  ]
  return {
    state: {
      ...s,
      storage: [...s.storage, ...added],
      nextManifest: s.nextManifest + 1,
      snapshots: [...s.snapshots, { id: nextId(s), day: s.day, manifests }],
    },
    note: `rewrite_data_files copies ${plural(small.length, 'small file')} into ${plural(added.length, 'bigger one')}, one per day. Queries open fewer files now. The small files stay in storage, because older snapshots list them.`,
  }
}

function expire(s: LakeState, all: boolean) {
  const current = currentSnapshot(s)
  const goes = (x: Snapshot) => x !== current && (all || x.day < s.day - KEEP_DAYS)
  const gone = s.snapshots.filter(goes)
  if (gone.length === 0) return null
  const kept = s.snapshots.filter((x) => !goes(x))
  const listed = new Set(kept.flatMap(filesOf))
  const freed = s.storage.filter(
    (f) => !listed.has(f.name) && gone.some((x) => filesOf(x).includes(f.name)),
  )
  const broken = s.query?.state === 'running' && freed.some((f) => s.query?.files.includes(f.name))
  return {
    state: {
      ...s,
      snapshots: kept,
      storage: s.storage.filter((f) => !freed.includes(f)),
      query: s.query && broken ? { ...s.query, state: 'failed' as const } : s.query,
    },
    note:
      `${plural(gone.length, 'snapshot')} ${gone.length === 1 ? 'goes' : 'go'}. ` +
      (freed.length > 0
        ? `${plural(freed.length, 'data file')} that only they listed ${freed.length === 1 ? 'is' : 'are'} deleted.`
        : 'No data file is deleted, because a kept snapshot still lists every one of them.') +
      (broken ? ' The running query needed some of those files, and it fails.' : ''),
  }
}

function step(s: LakeState, event: LakeEvent) {
  switch (event.type) {
    case 'stream':
      return stream(s)
    case 'compact':
      return compact(s)
    case 'expire':
      return expire(s, false)
    case 'expire-all':
      return expire(s, true)
    case 'orphans': {
      const old = filesBy(s, 'orphan').filter((f) => f.day <= s.day - ORPHAN_DAYS)
      if (old.length === 0) return null
      return {
        state: { ...s, storage: s.storage.filter((f) => !old.includes(f)) },
        note: `remove_orphan_files lists the folder and deletes ${old.map((f) => f.name).join(', ')}: no snapshot lists it, and it is ${ORPHAN_DAYS} days old or more.`,
      }
    }
    case 'manifests': {
      const { manifests } = currentSnapshot(s)
      if (manifests.length < 2) return null
      const merged = { name: `m${s.nextManifest}`, files: manifests.flatMap((m) => m.files) }
      return {
        state: {
          ...s,
          nextManifest: s.nextManifest + 1,
          snapshots: [...s.snapshots, { id: nextId(s), day: s.day, manifests: [merged] }],
        },
        note: `rewrite_manifests writes the entries of ${manifests.length} manifests into one. Query planning opens one file instead of ${manifests.length}. No data file is touched.`,
      }
    }
    case 'start-query': {
      if (s.query?.state === 'running') return null
      const x = currentSnapshot(s)
      return {
        state: { ...s, query: { snapshot: x.id, files: filesOf(x), state: 'running' as const } },
        note: `A long query starts on snapshot ${x.id}. It needs its ${plural(filesOf(x).length, 'file')} until it ends.`,
      }
    }
    case 'finish-query':
      if (s.query?.state !== 'running') return null
      return {
        state: { ...s, query: { ...s.query, state: 'done' as const } },
        note: `The query ends. All files of snapshot ${s.query.snapshot} were still there.`,
      }
  }
}

function next(s: LakeState): LakeEvent | null {
  if (s.day < 3) return { type: 'stream' }
  if (!s.storage.some((f) => f.mb > SMALL_MB)) return { type: 'compact' }
  for (const type of ['expire', 'orphans'] as const) if (step(s, { type })) return { type }
  if (filesBy(s, 'old').length > 0 && s.day < LAST_DAY) return { type: 'stream' }
  return step(s, { type: 'manifests' }) && { type: 'manifests' }
}

const START: LakeState = {
  day: 0,
  // The empty table; its first snapshot goes away with the first expiry.
  snapshots: [{ id: 0, day: 0, manifests: [] }],
  storage: [],
  query: null,
  nextManifest: 1,
}

function initial(): LakeState {
  const s = stream(START)?.state ?? START
  return {
    ...s,
    snapshots: s.snapshots.slice(1),
    storage: [...s.storage, { name: 'lost-1', day: 1, mb: SMALL_MB }],
  }
}

const machine: Machine<LakeState, LakeEvent> = {
  initial: initial(),
  intro:
    'Day 1 of the clickstream table: 3 commits, 3 small files. A fourth write failed and left lost-1, which no snapshot lists.',
  step,
  next,
}

const SIZES = ['It goes down', 'It stays the same', 'It goes up'] as const

export const MACHINE = predictOnce(machine, {
  ask: (s, after) => {
    const compacted = s.day === 3 && !s.storage.some((f) => f.mb > SMALL_MB)
    const to = compacted && after({ type: 'compact' })
    if (!to) return null
    const change = Math.sign(storageMb(to) - storageMb(s))
    return {
      text: 'compaction is about to join the small files. What happens to the storage used?',
      options: SIZES,
      answer: SIZES[change + 1] ?? SIZES[1],
      why: 'The small files stay for older snapshots. The space comes back only when those snapshots have expired.',
    }
  },
  decides: (event) => event.type === 'compact',
})

export function code(event: { type: string } | null): { lines: string[]; current: number[] } {
  const blocks: [string, string[]][] = [
    ['', ['-- 1. join small files']],
    ['compact', ['CALL system.rewrite_data_files(', "  'sales.clickstream');"]],
    ['', ['-- 2. free what they replaced']],
    [
      'expire',
      [
        'CALL system.expire_snapshots(',
        "  table => 'sales.clickstream',",
        `  older_than => <${event?.type === 'expire-all' ? 'now' : '1 day ago'}>);`,
      ],
    ],
    ['', ['-- 3. leftovers of failed writes']],
    ['orphans', ['CALL system.remove_orphan_files(', "  table => 'sales.clickstream');"]],
    ['', ['-- 4. when planning is slow']],
    ['manifests', ['CALL system.rewrite_manifests(', "  'sales.clickstream');"]],
  ]
  const lines: string[] = []
  const current: number[] = []
  for (const [type, text] of blocks) {
    const ran =
      event !== null && (event.type === type || (event.type === 'expire-all' && type === 'expire'))
    if (ran) current.push(...text.map((_, i) => lines.length + i))
    lines.push(...text)
  }
  return { lines, current }
}
