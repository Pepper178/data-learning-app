// Backups, the WAL archive, a failure and the restore, for one Postgres on one VM. Checked against
// https://www.postgresql.org/docs/17/continuous-archiving.html (a pg_dump file cannot be combined
// with WAL replay; segments wait in pg_wal while archiving fails and are sent when it works again;
// pg_backup_stop waits for the archive),
// https://github.com/cloudnative-pg/cloudnative-pg/blob/main/docs/src/wal_archiving.md
// (archive_timeout is 5min) and .../docs/src/recovery.md (targetTime).
//
// Simplified on purpose:
// - One database, one backup a day at 02:00, and every older backup and its WAL are kept.
// - The replica runs on the same VM with its own disk, and is synchronous.
// - Example durations: 60 min to build a VM, 40 to load a dump, 15 to copy a base backup back,
//   1 min to replay an hour of WAL, 10 to find out that a file is cut short, 30 s to fail over.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export type Protection = 'dump' | 'wal' | 'replica'
export type Failure = 'disk' | 'drop' | 'vm'
export interface Setup {
  protection: Protection
  /** Backups and WAL go to a bucket on another machine. */
  offsite: boolean
}

export interface Backup {
  at: number
  /** False: the file is cut short, although the job said success. */
  ok: boolean
  tested: boolean
}
export interface Work {
  what: string
  min: number
  ok: boolean
}
export interface RecoveryState {
  /** Minutes since Monday 00:00. */
  now: number
  backups: readonly Backup[]
  /** The archive has WAL up to this moment and refuses the rest; null: it works. */
  stuck: number | null
  failed: { kind: Failure; at: number } | null
  work: readonly Work[]
  /** Set when recovery is over. `point`: the data is as it was then; null: no copy left. */
  recovered: { point: number | null } | null
}
export type RecoveryEvent =
  | { type: 'wait' }
  | { type: 'fail'; kind: Failure }
  /** The archive stops accepting WAL, or accepts it again. */
  | { type: 'archive' }
  | { type: 'spoil' }
  | { type: 'test' }
  | { type: 'restore' }

const H = 60
const DAY = 24 * H
export const AXIS = 2 * DAY
const START = 22 * H
export const LAST = DAY + 22 * H
const GUIDED_FAILURE = DAY + 18 * H
const STEP = 4 * H
/** The last WAL segment is still open: up to archive_timeout of writes. */
export const OPEN_SEGMENT = 4

export const clock = (min: number) => {
  const m = min % DAY
  return `${min < DAY ? 'Mon' : 'Tue'} ${String(Math.floor(m / H)).padStart(2, '0')}:${String(m % H).padStart(2, '0')}`
}
export const span = (min: number) => {
  if (min === 0) return 'nothing'
  if (min < 1) return `${min * 60} s`
  const h = Math.floor(min / H)
  return [h > 0 && `${h} h`, min % H > 0 && `${min % H} min`].filter(Boolean).join(' ')
}

const newest = (s: RecoveryState) => s.backups.at(-1)
const hasWal = (c: Setup) => c.protection !== 'dump'
/** The backups that still exist after this failure. */
const reachable = (c: Setup, s: RecoveryState, kind: Failure) =>
  kind === 'vm' && !c.offsite ? [] : s.backups

/** WAL a restore can use after this failure. After a bad migration the server still has it all. */
const walEnd = (s: RecoveryState, kind: Failure, at: number) =>
  s.stuck ?? (kind === 'drop' ? at : s.now)

/** The latest moment the data can be brought back to, or null when nothing is left. */
export function restorePoint(c: Setup, s: RecoveryState, kind: Failure, at: number) {
  if (c.protection === 'replica' && kind === 'disk') return at
  const backup = reachable(c, s, kind).findLast((b) => b.ok)
  if (!backup) return null
  return hasWal(c) ? walEnd(s, kind, at) : backup.at
}

/** How far the archive reaches. After a bad migration the server still sends its last WAL. */
export const archivedTo = (s: RecoveryState) =>
  s.stuck ?? (s.failed?.kind === 'drop' ? s.failed.at : s.now)

/** What is lost when no backup can be read: after a bad migration the other tables remain. */
const allOf = (kind: Failure) => (kind === 'drop' ? 'table merchants' : 'everything')

/** What a dead disk would cost now: the exposure an engineer should know. */
export const exposure = (c: Setup, s: RecoveryState) => {
  const at = s.now + OPEN_SEGMENT
  const point = restorePoint(c, s, 'disk', at)
  return point === null ? 'everything' : span(at - point)
}
export const downtime = (s: RecoveryState) => s.work.reduce((sum, w) => sum + w.min, 0)
export function lost(s: RecoveryState): string | null {
  if (!s.recovered || !s.failed) return null
  return s.recovered.point === null ? allOf(s.failed.kind) : span(s.failed.at - s.recovered.point)
}
/** The dropped table's last WAL sits on the server that refuses to archive it. */
const fixFirst = (s: RecoveryState) => s.failed?.kind === 'drop' && s.stuck !== null && !s.recovered

const WHAT: Record<Failure, string> = {
  disk: 'The database disk dies',
  drop: 'A bad migration drops table merchants',
  vm: 'The whole VM is lost',
}

const FIRST_NOTE: Record<Protection, string> = {
  dump: 'A dump is a copy of 02:00. It cannot be brought forward with WAL.',
  wal: 'WAL files are only sent once they are closed, at the latest after 5 minutes.',
  replica: 'The replica has every commit, but that includes mistakes.',
}

function recovery(c: Setup): Machine<RecoveryState, RecoveryEvent> {
  const kindOfBackup = hasWal(c) ? 'base backup' : 'dump'

  function wait(s: RecoveryState) {
    if (s.failed || s.now + STEP > LAST) return null
    const now = s.now + STEP
    if (now !== DAY + 2 * H) {
      const risk = exposure(c, { ...s, now })
      return {
        state: { ...s, now },
        note:
          s.stuck === null
            ? `Four hours of orders later. If the disk died a few minutes from now, you would lose ${risk}.`
            : `Four hours later the archive still refuses WAL. The files pile up in pg_wal on the server's own disk${
                c.protection === 'replica'
                  ? '. The replica still covers a dead disk, but losing the VM would now cost more.'
                  : `, and the possible loss has grown to ${risk}.`
              }`,
      }
    }
    // A base backup is complete only when the WAL written during it is archived.
    if (hasWal(c) && s.stuck !== null)
      return {
        state: { ...s, now },
        note: 'The nightly base backup cannot finish: it needs the WAL written while it runs, and the archive refuses that. Monday’s backup stays the newest.',
      }
    return {
      state: { ...s, now, backups: [...s.backups, { at: now, ok: true, tested: false }] },
      note: `The nightly job writes a new ${kindOfBackup} and reports success. ${FIRST_NOTE[c.protection]}`,
    }
  }

  function archive(s: RecoveryState) {
    if (!hasWal(c)) return null
    if (s.stuck !== null) {
      if (s.failed && !fixFirst(s)) return null
      return {
        state: { ...s, stuck: null },
        note: 'The archive works again. Postgres had kept every WAL file it could not send, and now sends them in order. No gap is left.',
      }
    }
    if (s.failed) return null
    return {
      state: { ...s, stuck: s.now },
      note: `The archive refuses new WAL from ${clock(s.now)} on, for example because its key expired. The database works as before, so nobody notices without an alert.`,
    }
  }

  function test(s: RecoveryState) {
    const last = newest(s)
    if (s.failed || !last || last.tested) return null
    const older = s.backups.slice(0, -1)
    if (last.ok)
      return {
        state: { ...s, backups: [...older, { ...last, tested: true }] },
        note: `The ${kindOfBackup} of ${clock(last.at)} is restored into a scratch database. Tables and row counts match. Now you know, instead of hoping.`,
      }
    if (s.stuck !== null)
      return {
        state: s,
        note: `The test restore of ${clock(last.at)} fails: the file is cut short. A new base backup cannot finish while the archive refuses WAL, so repair that first.`,
      }
    return {
      state: {
        ...s,
        backups: [
          ...(last.at === s.now ? older : s.backups),
          { at: s.now, ok: true, tested: true },
        ],
      },
      note: `The test restore of ${clock(last.at)} fails: the file is cut short. You find out on a quiet day, fix the job and take a new ${kindOfBackup} now.`,
    }
  }

  function restore(s: RecoveryState) {
    const f = s.failed
    if (!f || s.recovered) return null
    if (c.protection === 'replica' && f.kind === 'disk')
      return {
        state: {
          ...s,
          work: [{ what: 'Promote the replica', min: 0.5, ok: true }],
          recovered: { point: f.at },
        },
        note: 'The replica had every commit on its own disk before the app was told so. It is promoted, and nothing is lost.',
      }
    const left = reachable(c, s, f.kind)
    const tried = s.work.filter((w) => !w.ok).length
    const backup = left.at(-1 - tried)
    const work =
      f.kind === 'vm' && s.work.length === 0
        ? [{ what: 'Build a new VM', min: 60, ok: true }]
        : [...s.work]
    if (!backup)
      return {
        state: { ...s, work, recovered: { point: null } },
        note:
          left.length === 0
            ? 'Every backup was on the VM that is gone. There is nothing to restore from.'
            : f.kind === 'drop'
              ? 'No older backup is left to try. The other tables are still there, but table merchants is gone.'
              : 'No older backup is left to try. The data is gone.',
      }
    if (!backup.ok)
      return {
        state: {
          ...s,
          work: [
            ...work,
            { what: `Try the ${clock(backup.at)} ${kindOfBackup}`, min: 10, ok: false },
          ],
        },
        note: `The ${kindOfBackup} of ${clock(backup.at)} is cut short: the restore stops with an error. The job had reported success. Ten minutes are gone, and an older one has to do.`,
      }
    if (!hasWal(c))
      return {
        state: {
          ...s,
          work: [...work, { what: `Load the ${clock(backup.at)} dump`, min: 40, ok: true }],
          recovered: { point: backup.at },
        },
        note: `The dump of ${clock(backup.at)} is loaded. Everything written after it is lost: ${span(f.at - backup.at)}.${f.kind === 'drop' ? ' The bad migration is undone, and so is every order since the dump.' : ''}`,
      }
    const point = walEnd(s, f.kind, f.at)
    const replay = Math.ceil((point - backup.at) / H)
    return {
      state: {
        ...s,
        work: [
          ...work,
          { what: `Copy the ${clock(backup.at)} base backup`, min: 15, ok: true },
          { what: `Replay WAL up to ${clock(point)}`, min: replay, ok: true },
        ],
        recovered: { point },
      },
      note:
        f.kind === 'drop' && s.stuck === null
          ? `The base backup of ${clock(backup.at)} is brought forward with WAL and stops just before the drop at ${clock(f.at)}. Table merchants is back, with all its rows.${c.protection === 'replica' ? ' The replica could not help: it had dropped the table too.' : ''}`
          : `The base backup of ${clock(backup.at)} is brought forward with WAL to ${clock(point)}, where the archive ends. ${span(f.at - point)} of writes were not in the archive and are lost.`,
    }
  }

  return {
    initial: {
      now: START,
      backups: [{ at: 2 * H, ok: true, tested: false }],
      stuck: null,
      failed: null,
      work: [],
      recovered: null,
    },
    intro: `It is Monday 22:00 and the last ${kindOfBackup} is from 02:00. Let time pass, and let something fail whenever you like.`,
    step(s, e) {
      switch (e.type) {
        case 'wait':
          return wait(s)
        case 'archive':
          return archive(s)
        case 'spoil': {
          const last = newest(s)
          if (s.failed || !last?.ok) return null
          return {
            state: {
              ...s,
              backups: [...s.backups.slice(0, -1), { ...last, ok: false, tested: false }],
            },
            note: `The ${kindOfBackup} of ${clock(last.at)} is cut short in the bucket. The job said success, so no alert is sent. Only a restore can show it.`,
          }
        }
        case 'test':
          return test(s)
        case 'fail': {
          if (s.failed) return null
          const at = s.now + OPEN_SEGMENT
          return {
            state: { ...s, failed: { kind: e.kind, at } },
            note: `${clock(at)}: ${WHAT[e.kind].charAt(0).toLowerCase()}${WHAT[e.kind].slice(1)}. ${
              e.kind === 'drop'
                ? 'The app is stopped at once. The server itself still runs, with its WAL.'
                : e.kind === 'disk'
                  ? 'The data and the WAL files on that disk are gone.'
                  : `Everything on the VM is gone${c.offsite ? '. The off-site bucket is not' : ', and Silo with the backups was on it'}.`
            }${s.stuck !== null && e.kind === 'drop' ? ' Repair the archive before you restore, so that the last WAL gets out.' : ''}`,
          }
        }
        case 'restore':
          return restore(s)
      }
    },
    next(s) {
      if (s.recovered) return null
      if (s.failed) return { type: fixFirst(s) ? 'archive' : 'restore' }
      return s.now < GUIDED_FAILURE ? { type: 'wait' } : { type: 'fail', kind: 'disk' }
    },
  }
}

function ask(c: Setup, s: RecoveryState): Ask | null {
  const f = s.failed
  if (!f || s.recovered || fixFirst(s)) return null
  const point = restorePoint(c, s, f.kind, f.at)
  const answer = point === null ? allOf(f.kind) : span(f.at - point)
  const last = newest(s)
  const options = new Set([
    'nothing',
    span(OPEN_SEGMENT),
    ...(last ? [span(f.at - last.at)] : []),
    answer,
    allOf(f.kind),
  ])
  return {
    text: 'how much of the data will be lost?',
    options: [...options],
    answer,
    why:
      point === null
        ? 'A copy helps only if it survives the failure and can be read.'
        : answer === 'nothing'
          ? f.kind === 'drop'
            ? 'A backup plus all the WAL can stop at any moment, also just before the mistake.'
            : 'With a synchronous replica, a commit returns only when a second disk has it.'
          : `The data goes back to ${clock(point)}, the last moment a readable copy covers.`,
  }
}

export function machine(c: Setup) {
  const m = recovery(c)
  return predictOnce(m, {
    ask: (s) => ask(c, s),
    decides: (e, s) => e.type === 'restore' && m.step(s, e)?.state.recovered !== null,
    place: 'timeline',
  })
}

export function code(c: Setup): string[] {
  const store = c.offsite
    ? ['    endpointURL: >-', '      https://offsite.example.org']
    : ['    endpointURL: >-', '      http://silo.storage:9000']
  if (!hasWal(c))
    return [
      'kind: CronJob',
      'metadata: {name: pg-dump-nightly}',
      'spec:',
      '  schedule: "0 2 * * *"',
      '# runs, for every database:',
      'pg_dump -d "$db" | gzip > "$file"',
      ...(c.offsite
        ? ['# then copies it off the VM:', 'mc mirror silo/backups \\', '  offsite/backups']
        : ['# into Silo, on the same VM']),
    ]
  return [
    'kind: ObjectStore',
    'metadata: {name: pg-store}',
    'spec:',
    '  configuration:',
    '    destinationPath: s3://backups/',
    ...store,
    'kind: ScheduledBackup',
    'spec:',
    '  schedule: "0 0 2 * * *"',
    'kind: Cluster',
    'spec:',
    `  instances: ${c.protection === 'replica' ? '2  # synchronous' : '1'}`,
    '  plugins:  # barman-cloud',
    '  - isWALArchiver: true',
  ]
}

/** What brings the data back, once it is back. */
export function restoreCode(c: Setup, s: RecoveryState): string[] {
  const { failed, recovered } = s
  if (!failed || !recovered || recovered.point === null) return []
  if (c.protection === 'replica' && failed.kind === 'disk')
    return ['# the operator promotes it:', 'kubectl cnpg status platform-pg']
  if (!hasWal(c)) return ['gunzip -c airflow.sql.gz |', '  psql -d airflow']
  const lines = ['bootstrap:', '  recovery:', '    source: origin']
  if (failed.kind !== 'drop' || recovered.point !== failed.at)
    return [...lines, '# no target: replay all WAL']
  const day = failed.at < DAY ? '07' : '08'
  const before = clock(failed.at - 1).slice(4)
  return [
    ...lines,
    '    recoveryTarget:',
    '      targetTime:',
    `        "2026-12-${day} ${before}:59"`,
  ]
}

export const currentLines = (c: Setup, e: { type: string } | null): number[] => {
  const lines = code(c)
  const at = (needle: string) => lines.findIndex((l) => l.includes(needle))
  if (e?.type === 'archive') return [at('isWALArchiver')]
  if (e?.type === 'wait' || e?.type === 'spoil' || e?.type === 'test') return [at('schedule:')]
  return []
}
