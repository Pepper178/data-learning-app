// Which data files snapshots share, and what expiry and orphan cleanup may delete. Checked
// against https://iceberg.apache.org/docs/latest/maintenance/,
// https://iceberg.apache.org/docs/latest/spark-procedures/ (expire_snapshots,
// remove_orphan_files, rollback_to_snapshot), https://iceberg.apache.org/docs/latest/branching/
// and RemoveSnapshots at apache-iceberg-1.12.0 (snapshots a rollback left behind are kept
// until they are old enough, tagged ones are kept).
//
// Simplified on purpose: snapshot ids count up, the metadata files between a snapshot and its
// data files are left out, and expiry keeps 2 days instead of the default 5.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export interface DataFile {
  name: string
  /** The night it was written. */
  night: number
}
export interface Snapshot {
  id: number
  night: number
  parent: number | null
  files: readonly string[]
  change: string
}
export interface ExpiryState {
  night: number
  snapshots: readonly Snapshot[]
  /** The current snapshot of the main branch. */
  main: number
  /** Snapshots a rollback left behind, expired or not. */
  rolledBack: readonly number[]
  tag: number | null
  /** What is in object storage, whether or not a snapshot names it. */
  storage: readonly DataFile[]
  /** The last time travel: the snapshot asked for, and the files read, or null if it is gone. */
  travel: { id: number; files: number | null } | null
}
export type ExpiryEvent =
  | { type: 'load' }
  | { type: 'append' }
  | { type: 'crash' }
  | { type: 'rollback' }
  | { type: 'tag' }
  | { type: 'expire' }
  | { type: 'orphans' }
  | { type: 'travel' }

export const FILE_GB = 100
export const KEEP_NIGHTS = 2
export const ORPHAN_NIGHTS = 3
const LAST_NIGHT = 8

export const snapshotOf = (s: ExpiryState, id: number): Snapshot | undefined =>
  s.snapshots.find((x) => x.id === id)

export const usedBy = (s: ExpiryState, file: string): number[] =>
  s.snapshots.filter((x) => x.files.includes(file)).map((x) => x.id)
export const orphans = (s: ExpiryState): DataFile[] =>
  s.storage.filter((f) => usedBy(s, f.name).length === 0)

/** Snapshots that expire_snapshots(older_than => 2 nights ago, retain_last => 1) removes. */
export const expiring = (s: ExpiryState): Snapshot[] =>
  s.snapshots.filter((x) => x.night < s.night - KEEP_NIGHTS && x.id !== s.main && x.id !== s.tag)

const list = (names: readonly (string | number)[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

function commit(s: ExpiryState, change: string, added: string, replaced: (f: string) => boolean) {
  const night = s.night + 1
  // A snapshot id is never used twice, even when its first owner has expired.
  const id = Math.max(s.main, ...s.rolledBack) + 1
  const files = [...(snapshotOf(s, s.main)?.files ?? []).filter((f) => !replaced(f)), added]
  return {
    ...s,
    night,
    main: id,
    snapshots: [...s.snapshots, { id, night, parent: s.main, files, change }],
    storage: [...s.storage, { name: added, night }],
    travel: null,
  }
}

function step(s: ExpiryState, event: ExpiryEvent) {
  const night = s.night + 1
  const writes = event.type === 'load' || event.type === 'append' || event.type === 'crash'
  if (writes && night > LAST_NIGHT) return null
  switch (event.type) {
    case 'load': {
      const state = commit(s, 'overwrites east', `east-${night}`, (f) => f.startsWith('east'))
      return {
        state,
        note: `Night ${night}: the load overwrites the east warehouse with east-${night}. Snapshot ${state.main} lists the new file and still shares the west files. The replaced files stay in storage.`,
      }
    }
    case 'append': {
      const state = commit(s, 'appends', `west-${night}`, () => false)
      return {
        state,
        note: `Night ${night}: west-${night} is appended. Snapshot ${state.main} lists every file of snapshot ${s.main} plus the new one. Nothing is copied.`,
      }
    }
    case 'crash':
      return {
        state: {
          ...s,
          night,
          storage: [...s.storage, { name: `lost-${night}`, night }],
          travel: null,
        },
        note: `Night ${night}: a load writes lost-${night} and dies before its commit. No snapshot lists the file, so it is an orphan.`,
      }
    case 'rollback': {
      const parent = snapshotOf(s, s.main)?.parent
      const to = parent === null || parent === undefined ? undefined : snapshotOf(s, parent)
      if (!to) return null
      return {
        state: { ...s, main: to.id, rolledBack: [...s.rolledBack, s.main], travel: null },
        note: `rollback_to_snapshot makes snapshot ${to.id} current again. Only metadata changes. Snapshot ${s.main} and its files stay until it expires.`,
      }
    }
    case 'tag':
      if (s.tag !== null) return null
      return {
        state: { ...s, tag: s.main },
        note: `Snapshot ${s.main} is tagged month-end. Expiry skips it as long as the tag exists.`,
      }
    case 'expire': {
      const gone = expiring(s)
      if (gone.length === 0) return null
      const kept = s.snapshots.filter((x) => !gone.includes(x))
      const listed = (snapshots: readonly Snapshot[]) => new Set(snapshots.flatMap((x) => x.files))
      const [before, after] = [listed(s.snapshots), listed(kept)]
      const deleted = s.storage.filter((f) => before.has(f.name) && !after.has(f.name))
      const shared = [...listed(gone)].filter((f) => after.has(f))
      return {
        state: {
          ...s,
          snapshots: kept,
          storage: s.storage.filter((f) => !deleted.includes(f)),
          travel: null,
        },
        note:
          `Snapshot ${list(gone.map((x) => x.id))} ${gone.length === 1 ? 'goes' : 'go'}. ` +
          (deleted.length > 0
            ? `${list(deleted.map((f) => f.name))} ${deleted.length === 1 ? 'was' : 'were'} listed nowhere else and ${deleted.length === 1 ? 'is' : 'are'} deleted.`
            : 'No file is deleted.') +
          (shared.length > 0
            ? ` ${list(shared)} ${shared.length === 1 ? 'stays: a kept snapshot lists it' : 'stay: a kept snapshot lists them'}.`
            : '') +
          (orphans(s).length > 0 ? ' Expiry never saw the orphan.' : ''),
      }
    }
    case 'orphans': {
      const old = orphans(s).filter((f) => f.night <= s.night - ORPHAN_NIGHTS)
      if (old.length === 0) return null
      return {
        state: { ...s, storage: s.storage.filter((f) => !old.includes(f)) },
        note: `remove_orphan_files compares the folder with the metadata. ${list(old.map((f) => f.name))} ${old.length === 1 ? 'is' : 'are'} listed nowhere and at least ${ORPHAN_NIGHTS} days old, so ${old.length === 1 ? 'it is' : 'they are'} deleted.`,
      }
    }
    case 'travel': {
      if (s.travel) return null
      const found = snapshotOf(s, 1)
      return {
        state: { ...s, travel: { id: 1, files: found?.files.length ?? null } },
        note: found
          ? `Snapshot 1 still exists, so the query reads the table of night 1 from ${list(found.files)}.`
          : 'Snapshot 1 has expired. The query fails, and no setting brings it back.',
      }
    }
  }
}

/** What happens each night if the learner only steps forward. */
const NIGHTS: readonly ExpiryEvent[] = [{ type: 'append' }, { type: 'crash' }, { type: 'load' }]

function next(s: ExpiryState): ExpiryEvent | null {
  const nightly = NIGHTS[s.night - 1]
  if (nightly) return nightly
  for (const type of ['expire', 'orphans'] as const) if (step(s, { type })) return { type }
  // The crashed load of night 3 is old enough to be cleaned up in night 6.
  if (orphans(s).length > 0) return step(s, { type: 'load' }) && { type: 'load' }
  return !snapshotOf(s, 1) && !s.travel ? { type: 'travel' } : null
}

export const BASE: Machine<ExpiryState, ExpiryEvent> = {
  initial: {
    night: 1,
    snapshots: [
      { id: 1, night: 1, parent: null, files: ['west-1', 'east-1'], change: 'first load' },
    ],
    main: 1,
    rolledBack: [],
    tag: null,
    storage: [
      { name: 'west-1', night: 1 },
      { name: 'east-1', night: 1 },
    ],
    travel: null,
  },
  intro:
    'The inventory table after night 1: one snapshot that lists two data files of 100 GB, one per warehouse.',
  step,
  next,
}

const files = (n: number) => `${n} file${n === 1 ? '' : 's'}`

export const MACHINE = predictOnce(BASE, {
  ask: (s, after) => {
    const gone = expiring(s)
    const kept = after({ type: 'expire' })
    if (!kept) return null
    const answer = s.storage.length - kept.storage.length
    const named = new Set(gone.flatMap((x) => x.files)).size
    // Ask only when the snapshots that go share a file with one that stays.
    if (answer === named) return null
    const all = named + orphans(s).length
    return {
      text: `expiry removes snapshot ${list(gone.map((x) => x.id))}, which list${gone.length === 1 ? 's' : ''} ${files(named)}. How many data files does it delete?`,
      options: [...new Set([answer, named, all === named ? named + 1 : all])]
        .sort((a, b) => a - b)
        .map(files),
      answer: files(answer),
      why: 'Expiry deletes only what no kept snapshot lists. It never looks for files that no snapshot listed.',
    }
  },
  decides: (event) => event.type === 'expire',
})

export function code(event: { type: string } | null): { lines: string[]; current: number[] } {
  const blocks: [string, string[]][] = [
    [
      'load',
      [
        // Without PARTITION, Spark's default (static) overwrite replaces the whole table:
        // https://iceberg.apache.org/docs/latest/spark-writes/#static-overwrite
        'INSERT OVERWRITE inventory',
        "PARTITION (warehouse = 'east')",
        'SELECT item, stock FROM staging;',
      ],
    ],
    ['append', ['INSERT INTO inventory', "SELECT * FROM staging; -- 'west'"]],
    ['rollback', ['CALL system.rollback_to_snapshot(', "  'sales.inventory', <parent id>);"]],
    ['tag', ['ALTER TABLE inventory', 'CREATE TAG `month-end`;']],
    [
      'expire',
      [
        'CALL system.expire_snapshots(',
        "  table => 'sales.inventory',",
        '  older_than => <2 nights ago>,',
        '  retain_last => 1);',
      ],
    ],
    ['orphans', ['CALL system.remove_orphan_files(', "  table => 'sales.inventory');"]],
    ['travel', ['SELECT * FROM inventory', 'VERSION AS OF 1;']],
  ]
  const lines: string[] = []
  const current: number[] = []
  for (const [type, text] of blocks) {
    if (event?.type === type) current.push(...text.map((_, i) => lines.length + i))
    lines.push(...text)
  }
  return { lines, current }
}
