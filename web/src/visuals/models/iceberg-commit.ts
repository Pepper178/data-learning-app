// Appends to an Iceberg table: files first, then metadata, then a compare-and-swap of the
// catalog pointer. Checked against the spec (https://iceberg.apache.org/spec/, "Optimistic
// Concurrency", "Commit Conflict Resolution and Retry", "Metastore Tables"),
// https://iceberg.apache.org/docs/latest/reliability/ and the source: SnapshotProducer,
// FastAppend, BaseMetastoreTableOperations and jdbc/JdbcTableOperations.
//
// Simplified on purpose:
// - File names are short. Real ones hold a UUID: 00004-<uuid>.metadata.json and
//   snap-<snapshot id>-<attempt>-<uuid>.avro. Real snapshot ids are random 64-bit numbers.
// - The catalog is the JDBC catalog, where the writer writes metadata.json itself. It first
//   reads the pointer and then runs the UPDATE; only the UPDATE is shown. With a REST
//   catalog the catalog service writes metadata.json, and the rule is the same.
// - Each writer appends once, and a killed writer is a dead process, so it cleans up nothing.
// - Appends never conflict. What makes a retry fail is the topic of iceberg-concurrent-commit.
import type { Machine } from '../kit/sim'

export type Writer = 'A' | 'B'
export type Scenario = 'one' | 'race'
export type Level = 'metadata' | 'list' | 'manifest' | 'data'

export interface TableFile {
  name: string
  level: Level
  by: Writer | null
  /** The files this one names, one level down the tree. */
  refs: readonly string[]
  /** For data: how many Parquet files the entry stands for. */
  count: number
}

export interface MetadataFile extends TableFile {
  level: 'metadata'
  version: number
  /** Oldest first; the last one is the current snapshot. */
  snapshots: readonly { id: number; list: string }[]
  previous: string | null
}

export type AnyFile = MetadataFile | (TableFile & { level: Exclude<Level, 'metadata'> })

export type Phase =
  'ready' | 'data' | 'manifest' | 'list' | 'metadata' | 'refused' | 'committed' | 'killed'

export interface WriterState {
  phase: Phase
  /** The metadata file its manifest list and metadata.json are built on. */
  base: string | null
  /** What it would commit now. A refused attempt drops its list and metadata. */
  files: Partial<Record<Level, string>>
  attempts: number
}

export interface Question {
  kind: 'read' | 'race'
  writer: Writer
  text: string
  options: readonly string[]
  answer: string
  why: string
  prediction?: string | null
  revealed: boolean
}

export interface CommitState {
  files: readonly AnyFile[]
  /** The one thing the catalog stores: the current metadata file. */
  pointer: string
  writers: Partial<Record<Writer, WriterState>>
  /** `running` is the metadata file the running query loaded when it started. */
  query: { running: string | null; results: readonly number[] }
  /** The writer that acted last. */
  acting: Writer
  swap: { writer: Writer; from: string; to: string; ok: boolean } | null
  question: Question | null
}

export type CommitEvent =
  /** The writer's next action: write the next level of the tree, or swap the pointer. */
  | { type: 'advance'; writer: Writer }
  | { type: 'kill'; writer: Writer }
  | { type: 'start-query' }
  | { type: 'finish-query' }
  | { type: 'predict'; value: string | null }

export const WRITERS: readonly Writer[] = ['A', 'B']
export const NEW_FILES: Record<Writer, number> = { A: 40, B: 25 }
const SNAPSHOT_ID: Record<Writer, number> = { A: 71, B: 52 }

export const count = (n: number) => `${n.toLocaleString('en-US')} files`

function fileOf(s: CommitState, name: string): AnyFile {
  const file = s.files.find((f) => f.name === name)
  if (!file) throw new Error(`No file ${name}`)
  return file
}

function metadataOf(s: CommitState, name: string): MetadataFile {
  const file = fileOf(s, name)
  if (file.level !== 'metadata') throw new Error(`${name} is not a metadata file`)
  return file
}

export function currentSnapshot(
  s: CommitState,
  metadata = s.pointer,
): { id: number; list: string } {
  const snapshot = metadataOf(s, metadata).snapshots.at(-1)
  if (!snapshot) throw new Error(`${metadata} has no snapshot`)
  return snapshot
}

/** Every file a reader can reach by following names down the tree from this file. */
function reach(s: CommitState, name: string): string[] {
  return [name, ...fileOf(s, name).refs.flatMap((ref) => reach(s, ref))]
}

/** Data files in the current snapshot of a metadata file: what a query on it reads. */
export function visibleFiles(s: CommitState, metadata = s.pointer): number {
  const names = new Set(reach(s, currentSnapshot(s, metadata).list))
  return s.files.reduce((sum, f) => sum + (names.has(f.name) ? f.count : 0), 0)
}

const ended = (w: WriterState) => w.phase === 'committed' || w.phase === 'killed'

/**
 * in-table: reachable from the catalog pointer. previous: an older metadata.json.
 * pending: a live writer still means to commit it. refused: from an attempt that lost the
 * swap. orphan: nothing will ever name it.
 */
export type FileStatus = 'in-table' | 'previous' | 'pending' | 'refused' | 'orphan'

export function statusOf(s: CommitState, file: AnyFile): FileStatus {
  if (reach(s, s.pointer).includes(file.name)) return 'in-table'
  for (let m = metadataOf(s, s.pointer).previous; m; m = metadataOf(s, m).previous)
    if (m === file.name) return 'previous'
  const writer = file.by && s.writers[file.by]
  if (!writer || ended(writer)) return 'orphan'
  return Object.values(writer.files).includes(file.name) ? 'pending' : 'refused'
}

/** Files in storage, counting every Parquet file, that nothing names or will name. */
export function orphans(s: CommitState): number {
  return s.files
    .filter((f) => statusOf(s, f) === 'orphan')
    .reduce((sum, f) => sum + Math.max(f.count, 1), 0)
}

/** The label of the writer's next action. */
export function actionOf(w: WriterState): string {
  switch (w.phase) {
    case 'ready':
      return 'Write data files'
    case 'data':
      return 'Write manifest'
    case 'manifest':
      return 'Write manifest list'
    case 'refused':
      return 'Retry: new manifest list'
    case 'list':
      return 'Write metadata.json'
    default:
      return 'Swap the pointer'
  }
}

function put(s: CommitState, writer: Writer, change: Partial<WriterState>, file?: AnyFile) {
  const before = s.writers[writer]
  if (!before) return s
  const files = file ? { ...before.files, [file.level]: file.name } : before.files
  return {
    ...s,
    files: file ? [...s.files, file] : s.files,
    writers: { ...s.writers, [writer]: { ...before, files, ...change } },
    acting: writer,
  }
}

type Step = ReturnType<Machine<CommitState, CommitEvent>['step']>

function swap(s: CommitState, writer: Writer, w: WriterState): Step {
  const { base } = w
  const { list, metadata: to } = w.files
  if (!base || !list || !to) return null
  const ok = s.pointer === base
  const result = { writer, from: base, to, ok }
  if (!ok) {
    const { data, manifest } = w.files
    return {
      state: {
        ...put(s, writer, {
          phase: 'refused',
          files: { ...(data && { data }), ...(manifest && { manifest }) },
        }),
        swap: result,
      },
      note: `The catalog refuses writer ${writer}: the pointer is ${s.pointer}, not ${base}. Nothing changes for readers. The data files and the manifest are still good; the manifest list and metadata.json are not.`,
    }
  }
  const moved: CommitState = {
    ...put(s, writer, { phase: 'committed' }),
    pointer: to,
    swap: result,
  }
  // After a successful commit the writer deletes the manifest lists of its lost attempts.
  const files = moved.files.filter((f) => f.by !== writer || f.level !== 'list' || f.name === list)
  const state = { ...moved, files }
  return {
    state,
    note:
      `The pointer was still ${base}, so the catalog moves it to ${to} in one atomic update. ` +
      `New queries see all ${NEW_FILES[writer]} files of writer ${writer} at once.` +
      (s.query.running ? ' The running query keeps its snapshot.' : '') +
      (files.length < moved.files.length
        ? ' The writer deletes its refused manifest list; the refused metadata.json stays behind.'
        : ''),
  }
}

function advance(s: CommitState, writer: Writer): Step {
  const w = s.writers[writer]
  if (!w || ended(w)) return null
  const id = writer.toLowerCase()
  const n = NEW_FILES[writer]
  const { data, manifest, list } = w.files
  switch (w.phase) {
    case 'ready':
      return {
        state: put(
          s,
          writer,
          { phase: 'data' },
          { name: `${id}-data`, level: 'data', by: writer, refs: [], count: n },
        ),
        note: `Writer ${writer} writes ${n} Parquet files to object storage. No metadata names them, so no query reads them.`,
      }
    case 'data':
      if (!data) return null
      return {
        state: put(
          s,
          writer,
          { phase: 'manifest' },
          { name: `${id}-m0.avro`, level: 'manifest', by: writer, refs: [data], count: 0 },
        ),
        note: `Writer ${writer} writes a manifest: the paths of its ${n} files, with their partition values and column statistics.`,
      }
    case 'manifest':
    case 'refused': {
      if (!manifest) return null
      // SnapshotProducer refreshes the table before it builds each attempt.
      const base = s.pointer
      const attempts = w.attempts + 1
      const parent = currentSnapshot(s)
      const kept = fileOf(s, parent.list).refs
      const name = `snap-${SNAPSHOT_ID[writer]}-${attempts}.avro`
      return {
        state: put(
          s,
          writer,
          { phase: 'list', base, attempts },
          { name, level: 'list', by: writer, refs: [manifest, ...kept], count: 0 },
        ),
        note:
          w.phase === 'refused'
            ? `Writer ${writer} reloads the table, now at ${base}, and writes a new manifest list with the other writer’s manifest in it. It reuses its own manifest and its ${n} data files.`
            : `Writer ${writer} loads ${base} and writes a manifest list for snapshot ${SNAPSHOT_ID[writer]}: its new manifest plus every manifest of snapshot ${parent.id}, reused as they are.`,
      }
    }
    case 'list': {
      if (!w.base || !list) return null
      const base = metadataOf(s, w.base)
      const version = base.version + 1
      const name = `0000${version}-${id}.json`
      const snapshots = [...base.snapshots, { id: SNAPSHOT_ID[writer], list }]
      return {
        state: put(
          s,
          writer,
          { phase: 'metadata' },
          {
            name,
            level: 'metadata',
            by: writer,
            refs: snapshots.map((x) => x.list),
            count: 0,
            version,
            snapshots,
            previous: base.name,
          },
        ),
        note: `Writer ${writer} writes ${name}: a copy of ${base.name} plus snapshot ${SNAPSHOT_ID[writer]}. The whole new tree is in storage, and the catalog still points at ${s.pointer}.`,
      }
    }
    default:
      return swap(s, writer, w)
  }
}

function kill(s: CommitState, writer: Writer): Step {
  const w = s.writers[writer]
  if (!w || w.phase === 'ready' || ended(w)) return null
  const state = put(s, writer, { phase: 'killed' })
  return {
    state,
    note: `Writer ${writer} dies before its swap. The pointer still names ${s.pointer}, so queries notice nothing. Its files stay in storage as orphans until a cleanup such as remove_orphan_files deletes them.`,
  }
}

function apply(s: CommitState, event: CommitEvent): Step {
  switch (event.type) {
    case 'advance':
      return advance(s, event.writer)
    case 'kill':
      return kill(s, event.writer)
    case 'start-query': {
      if (s.query.running) return null
      return {
        state: { ...s, query: { ...s.query, running: s.pointer } },
        note: `A query asks the catalog for the pointer and loads ${s.pointer}. It will read snapshot ${currentSnapshot(s).id}, ${count(visibleFiles(s))}, until it ends.`,
      }
    }
    case 'finish-query': {
      const { running, results } = s.query
      if (!running) return null
      const read = visibleFiles(s, running)
      return {
        state: { ...s, query: { running: null, results: [...results, read] } },
        note:
          `The query ends. It read ${count(read)}, all from snapshot ${currentSnapshot(s, running).id}` +
          (running === s.pointer ? '.' : ', although the table has moved on since it started.'),
      }
    }
    case 'predict':
      if (!s.question || s.question.revealed || s.question.prediction !== undefined) return null
      return {
        state: { ...s, question: { ...s.question, prediction: event.value } },
        note: `Writer ${s.question.writer} is about to ask the catalog for the swap.`,
      }
  }
}

const REFUSED = 'Refused: only its metadata is redone'

/** The question the state raises, answered by running the swap. */
function questionFor(s: CommitState, scenario: Scenario): Question | null {
  const writer = WRITERS.find((name) => {
    const w = s.writers[name]
    if (w?.phase !== 'metadata') return false
    return scenario === 'one' ? s.query.running !== null : w.base !== s.pointer
  })
  if (!writer) return null
  const after = apply(s, { type: 'advance', writer })?.state
  if (!after) return null

  if (scenario === 'race')
    return {
      kind: 'race',
      writer,
      text: `writer ${writer} asks for its swap, but the pointer has moved. What happens?`,
      options: [
        'Accepted: the last writer wins',
        REFUSED,
        'Refused: all its files are written again',
      ],
      answer: after.swap?.ok ? 'Accepted: the last writer wins' : REFUSED,
      why: `Writer ${writer}’s metadata does not contain the other append, so accepting it would drop those rows from the table.`,
      revealed: false,
    }
  const running = s.query.running ?? s.pointer
  return {
    kind: 'read',
    writer,
    text: 'a query is running when the pointer moves. What does it read?',
    options: [
      count(visibleFiles(s, running)),
      count(visibleFiles(after)),
      'It fails and must be rerun',
    ],
    answer: count(visibleFiles(after, running)),
    why: 'It loaded one metadata file when it started and follows only that tree. The next query asks the catalog again.',
    revealed: false,
  }
}

function step(scenario: Scenario, s: CommitState, event: CommitEvent): Step {
  const outcome = apply(s, event)
  if (!outcome || event.type === 'predict') return outcome
  const asked = s.question
  // Swapping without an answer counts as skipping.
  const swapped = event.type === 'advance' && outcome.state.swap !== s.swap
  const question = asked?.revealed
    ? asked
    : asked && swapped && asked.writer === event.writer
      ? { ...asked, prediction: asked.prediction ?? null, revealed: true }
      : questionFor(outcome.state, scenario)
  const kept =
    question && asked && !question.revealed && asked.prediction !== undefined
      ? { ...question, prediction: asked.prediction }
      : question
  return { ...outcome, state: { ...outcome.state, question: kept } }
}

function next(s: CommitState): CommitEvent | null {
  if (s.question && !s.question.revealed && s.question.prediction === undefined) return null
  const { running, results } = s.query
  const live = WRITERS.filter((name) => {
    const w = s.writers[name]
    return w && !ended(w)
  })
  // Without a query from before the commit there is nothing to compare afterwards.
  if (live.length > 0 && !running && results.length === 0) return { type: 'start-query' }
  // In a race the first writer prepares everything, then waits while the other one commits.
  const [first, second] = live
  if (first)
    return {
      type: 'advance',
      writer: second && s.writers[first]?.phase === 'metadata' ? second : first,
    }
  if (running && running === s.pointer && results.length > 0) return null
  return { type: running ? 'finish-query' : 'start-query' }
}

const TABLE: readonly AnyFile[] = [
  {
    name: '00003.json',
    level: 'metadata',
    by: null,
    refs: ['snap-38-1.avro'],
    count: 0,
    version: 3,
    snapshots: [{ id: 38, list: 'snap-38-1.avro' }],
    previous: null,
  },
  { name: 'snap-38-1.avro', level: 'list', by: null, refs: ['m0.avro'], count: 0 },
  { name: 'm0.avro', level: 'manifest', by: null, refs: ['data'], count: 0 },
  { name: 'data', level: 'data', by: null, refs: [], count: 2400 },
]

const READY: WriterState = { phase: 'ready', base: null, files: {}, attempts: 0 }

const START: CommitState = {
  files: TABLE,
  pointer: '00003.json',
  writers: { A: READY },
  query: { running: null, results: [] },
  acting: 'A',
  swap: null,
  question: null,
}

/** Both appends have written their data and manifest, and a query is running. */
function raceStart(): CommitState {
  const events: CommitEvent[] = [
    { type: 'start-query' },
    { type: 'advance', writer: 'B' },
    { type: 'advance', writer: 'B' },
    { type: 'advance', writer: 'A' },
    { type: 'advance', writer: 'A' },
  ]
  return events.reduce<CommitState>((s, e) => apply(s, e)?.state ?? s, {
    ...START,
    writers: { A: READY, B: READY },
  })
}

export const MACHINES: Record<Scenario, Machine<CommitState, CommitEvent>> = {
  one: {
    initial: START,
    intro:
      'The catalog points at 00003.json. From there, names lead down to 2,400 data files. Writer A is about to append 40 more.',
    step: (s, e) => step('one', s, e),
    next,
  },
  race: {
    initial: raceStart(),
    intro:
      'Writers A and B have each written data files and a manifest. A query is reading snapshot 38. Whoever swaps the pointer first wins the race.',
    step: (s, e) => step('race', s, e),
    next,
  },
}

export function code(s: CommitState): string[] {
  const writer = s.acting
  const w = s.writers[writer]
  const tried = s.swap?.writer === writer && (w?.phase === 'refused' || w?.phase === 'committed')
  const base = w?.base ?? s.pointer
  const from = tried && s.swap ? s.swap.from : base
  const to =
    tried && s.swap
      ? s.swap.to
      : `0000${metadataOf(s, base).version + 1}-${writer.toLowerCase()}.json`
  return [
    `-- Spark SQL, writer ${writer}`,
    'INSERT INTO orders',
    `SELECT * FROM staging_${writer.toLowerCase()};`,
    `-- JDBC catalog, writer ${writer}'s swap`,
    'UPDATE iceberg_tables',
    'SET metadata_location',
    `  = '${to}'`,
    "WHERE table_name = 'orders'",
    'AND metadata_location',
    `  = '${from}';`,
    !tried ? '-- not run yet' : s.swap?.ok ? '-- UPDATE 1: swapped' : '-- UPDATE 0: refused',
    '-- Trino, the reader',
    'SELECT count(*) FROM orders;',
  ]
}

/** The lines the last event ran. */
export function currentLines(event: CommitEvent | null, s: CommitState): number[] {
  if (event?.type === 'start-query' || event?.type === 'finish-query') return [12]
  if (event?.type !== 'advance') return []
  const phase = s.writers[event.writer]?.phase
  return phase === 'refused' || phase === 'committed' ? [4, 5, 6, 7, 8, 9, 10] : [1, 2]
}
