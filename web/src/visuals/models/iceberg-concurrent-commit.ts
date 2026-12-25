// Two jobs commit to one table through a REST catalog: the compare-and-swap, the conflict
// check and the retry. Checked against
// https://iceberg.apache.org/docs/latest/reliability/ ("Concurrent write operations"),
// https://github.com/apache/iceberg/blob/main/open-api/rest-catalog-open-api.yaml (updateTable:
// assert-ref-snapshot-id, 409 CommitFailedException),
// https://iceberg.apache.org/docs/latest/configuration/ (commit.retry.num-retries 4,
// write.delete.isolation-level serializable) and the source at apache-iceberg-1.12.0:
// SnapshotProducer (refresh, validate, then commit; only CommitFailedException is retried),
// BaseRewriteFiles, BaseOverwriteFiles, MergingSnapshotProducer and ManifestFilterManager.
//
// Simplified on purpose: snapshot ids count up, names are short, the metadata files are left
// out (iceberg-commit shows them), and the delete is copy-on-write.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Writer = 'A' | 'B'
export type JobId = 'append' | 'compact' | 'delete' | 'delete-other'
export interface TableFile {
  name: string
  day: 1 | 5
}
export interface Commit {
  snapshot: number
  by: Writer
  job: JobId
  added: readonly TableFile[]
  removed: readonly string[]
}
export type Phase = 'ready' | 'written' | 'checked' | 'refused' | 'failed' | 'committed'
export interface WriterState {
  job: JobId
  phase: Phase
  /** The snapshot its scan read; conflicts are looked for in everything after it. */
  start: number
  /** The snapshot its new snapshot is built on, sent as the requirement. */
  base: number | null
  adds: readonly TableFile[]
  removes: readonly string[]
  requests: number
  problem: string | null
}
export interface RaceState {
  files: readonly TableFile[]
  /** What the catalog stores for main. */
  current: number
  log: readonly Commit[]
  writers: Record<Writer, WriterState>
  answer: { to: Writer; expected: number; found: number; ok: boolean } | null
}
export interface RaceEvent {
  type: 'advance'
  writer: Writer
}

export const JOBS: Record<JobId, string> = {
  append: 'Append late rows to 5 Dec',
  compact: 'Compact 5 Dec',
  delete: 'Delete a customer in 5 Dec',
  'delete-other': 'Delete a customer in 1 Dec',
}
export const WRITERS: readonly Writer[] = ['A', 'B']

const inSentence = (job: JobId) => JOBS[job].charAt(0).toLowerCase() + JOBS[job].slice(1)

const START: readonly TableFile[] = [
  { name: 'dec1-1', day: 1 },
  { name: 'dec5-1', day: 5 },
  { name: 'dec5-2', day: 5 },
]

const dayOf = (job: JobId) => (job === 'delete-other' ? 1 : 5)
const isDelete = (job: JobId) => job === 'delete' || job === 'delete-other'

/** What the job reads and writes, planned on the files that are current now. */
function plan(s: RaceState, writer: Writer, job: JobId) {
  const day = dayOf(job)
  const mine = s.files.filter((f) => f.day === day)
  const file = (what: string): TableFile => ({
    name: `${writer.toLowerCase()}-${what}${s.log.length > 0 ? `-${s.log.length + 1}` : ''}`,
    day,
  })
  if (job === 'append') return { adds: [file('late')], removes: [] }
  if (job === 'compact') return { adds: [file('big')], removes: mine.map((f) => f.name) }
  // The customer's rows are in the first file of the day.
  return { adds: [file('rest')], removes: mine.slice(0, 1).map((f) => f.name) }
}

/** Why the job may not commit on top of what happened since it read the table, or null. */
export function conflict(s: RaceState, w: WriterState): string | null {
  const since = s.log.filter((c) => c.snapshot > w.start)
  if (isDelete(w.job)) {
    // A compaction ("replace") adds files too, but no new rows, so it is not looked at here.
    const added = since
      .filter((c) => c.job !== 'compact')
      .flatMap((c) => c.added)
      .find((f) => f.day === dayOf(w.job))
    if (added)
      return `Found conflicting files that can contain records matching the filter: ${added.name}`
  }
  const missing = w.removes.filter((name) => !s.files.some((f) => f.name === name))
  return missing.length > 0 ? `Missing required files to delete: ${missing.join(', ')}` : null
}

/** The table after a commit. What replaces files takes their place, so rows can be followed. */
function filesAfter(files: readonly TableFile[], w: WriterState): TableFile[] {
  const at = files.findIndex((f) => w.removes.includes(f.name))
  if (at < 0) return [...files, ...w.adds]
  const left = files.filter((f) => !w.removes.includes(f.name))
  return [...left.slice(0, at), ...w.adds, ...left.slice(at)]
}

/** The label of the writer's next action. */
export function actionOf(w: WriterState): string {
  switch (w.phase) {
    case 'ready':
      return 'Read and write files'
    case 'written':
      return 'Refresh and check'
    case 'refused':
      return 'Retry: refresh, check'
    case 'failed':
      return 'Run the job again'
    default:
      return 'Ask to commit'
  }
}

const idle = (job: JobId, start: number): WriterState => ({
  job,
  phase: 'ready',
  start,
  base: null,
  adds: [],
  removes: [],
  requests: 0,
  problem: null,
})

const list = (names: readonly string[]) => names.join(' and ')

function step(s: RaceState, { writer }: RaceEvent) {
  const w = s.writers[writer]
  const put = (change: Partial<WriterState>, rest: Partial<RaceState> = {}): RaceState => ({
    ...s,
    answer: null,
    ...rest,
    writers: { ...s.writers, [writer]: { ...w, ...change } },
  })
  switch (w.phase) {
    case 'committed':
      return null
    case 'failed':
    case 'ready': {
      const { adds, removes } = plan(s, writer, w.job)
      return {
        state: put({ ...idle(w.job, s.current), phase: 'written', adds, removes }),
        note:
          `Job ${writer} reads snapshot ${s.current} and writes ${list(adds.map((f) => f.name))}. ` +
          (removes.length > 0
            ? `It is meant to replace ${list(removes)}, so its result is right only while ${removes.length === 1 ? 'that file is' : 'those files are'} in the table.`
            : 'It replaces nothing, so it needs nothing from the rest of the table.'),
      }
    }
    case 'written':
    case 'refused': {
      const problem = conflict(s, w)
      const others = s.log.filter((c) => c.snapshot > w.start)
      if (problem)
        return {
          state: put({ phase: 'failed', problem }),
          note: `Job ${writer} looks at what was committed since snapshot ${w.start} and finds a conflict. It fails with a ValidationException. Iceberg does not retry that: the job itself must run again.`,
        }
      return {
        state: put({ phase: 'checked', base: s.current }),
        note:
          others.length === 0
            ? `Job ${writer} loads the table again. Nothing was committed since snapshot ${w.start}, so it builds its snapshot on ${s.current}.`
            : `Job ${writer} looks at what was committed since snapshot ${w.start}. ${w.removes.length > 0 ? 'The files it replaces are still there, so there is' : 'An append has'} no conflict. It builds its snapshot on ${s.current} and keeps its data files.`,
      }
    }
    case 'checked': {
      const expected = w.base ?? s.current
      const ok = expected === s.current
      const answer = { to: writer, expected, found: s.current, ok }
      const requests = w.requests + 1
      if (!ok)
        return {
          state: put({ phase: 'refused', requests }, { answer }),
          note: `Job ${writer} asks: commit, if main is still at snapshot ${expected}. It is at ${s.current}, so the catalog answers 409. It does not know whether the changes fit together. Finding that out is the job of the writer.`,
        }
      const snapshot = s.current + 1
      return {
        state: put(
          { phase: 'committed', requests },
          {
            answer,
            current: snapshot,
            files: filesAfter(s.files, w),
            log: [
              ...s.log,
              { snapshot, by: writer, job: w.job, added: w.adds, removed: w.removes },
            ],
          },
        ),
        note: `Job ${writer} asks: commit, if main is still at snapshot ${expected}. It is, so the catalog moves main to snapshot ${snapshot} in one step.`,
      }
    }
  }
}

/** Both jobs prepare on the same snapshot; B commits first, then A finds out. */
function next(s: RaceState): RaceEvent | null {
  const { A, B } = s.writers
  const go = (writer: Writer): RaceEvent => ({ type: 'advance', writer })
  if (A.phase === 'ready' || A.phase === 'written') return go('A')
  if (B.phase !== 'committed') return go('B')
  return A.phase === 'committed' ? null : go('A')
}

const machine = (a: JobId, b: JobId): Machine<RaceState, RaceEvent> => ({
  initial: {
    files: START,
    current: 10,
    log: [],
    writers: { A: idle(a, 10), B: idle(b, 10) },
    answer: null,
  },
  intro:
    'Two jobs are about to change the orders table. The catalog says that main is at snapshot 10.',
  step,
  next,
})

const PASSES = 'Yes, it commits on top'
const FAILS = 'No, the job must run again'

export const raceOf = (a: JobId, b: JobId) =>
  predictOnce(machine(a, b), {
    ask: (s, after) => {
      const writer = WRITERS.find((name) => s.writers[name].phase === 'refused')
      const checked = writer && after({ type: 'advance', writer })
      if (!checked) return null
      const other = WRITERS.find((name) => name !== writer) ?? 'A'
      const passes = checked.writers[writer].phase === 'checked'
      return {
        text: `job ${writer} (${inSentence(s.writers[writer].job)}) was refused, because job ${other} (${inSentence(s.writers[other].job)}) came first. Can ${writer} still commit what it wrote?`,
        options: [PASSES, FAILS],
        answer: passes ? PASSES : FAILS,
        why: passes
          ? `Everything job ${writer} relied on is still true, so only its metadata is built again.`
          : `What job ${writer} wrote is based on files or rows that have changed since. Committing it would leave the table with wrong rows.`,
      }
    },
    decides: (event, s) => s.writers[event.writer].phase === 'refused',
  })

/** The answer to the last request, which stays true while the other job works. */
const ANSWER: Partial<Record<Phase, string>> = {
  committed: '-- 200 OK',
  refused: '-- 409 CommitFailedException',
  failed: '-- 409, then the check failed',
}

/** The commit request as the catalog sees it (shortened). */
export function request(s: RaceState, writer: Writer): { lines: string[]; current: number[] } {
  const w = s.writers[writer]
  const sent = s.answer?.to === writer ? s.answer : null
  const expected = w.base
  if (expected === null) return { lines: ['-- nothing sent yet'], current: [] }
  const lines = [
    'POST /v1/namespaces/sales',
    '     /tables/orders',
    '"requirements": [{',
    '  "type": "assert-ref-snapshot-id"',
    '  "ref": "main",',
    `  "snapshot-id": ${expected} }]`,
    '"updates": [',
    '  add-snapshot,',
    '  set-snapshot-ref main ]',
    ANSWER[w.phase] ?? '-- not sent yet',
  ]
  return { lines, current: sent ? [3, 4, 5, 9] : [] }
}
