// COPY INTO and its record of loaded files. Checked against
// https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into (files already loaded
// are skipped "even if the files have been modified since they were loaded"; force turns
// idempotency off; FILES names files) and
// https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/, and
// https://docs.databricks.com/aws/en/ingestion/file-metadata-column (_metadata in COPY INTO). A run
// that dies before its commit loads nothing: each SQL statement is one atomic transaction,
// https://docs.databricks.com/aws/en/lakehouse/acid.
//
// Example: 100 rows in a file. How the record is stored is internal to Databricks; here it is a
// list of names.
import { predictOnce } from './predict-once'

export interface SourceFile {
  name: string
  /** The amounts in the file are right. a.csv starts with wrong ones. */
  right: boolean
}
export interface Load {
  file: string
  right: boolean
  run: number
}
export type Kind = 'normal' | 'force' | 'files' | 'crash'
export interface CopyState {
  folder: readonly SourceFile[]
  /** Names of the files recorded as loaded. */
  ledger: readonly string[]
  /** What is in the table: one entry per loaded copy of a file. */
  table: readonly Load[]
  runs: number
  /** The last run and what it did with each file; null after any other event. */
  last: { kind: Kind; loaded: readonly string[]; skipped: readonly string[] } | null
}
export type CopyEvent =
  | { type: 'run'; kind: Kind }
  | { type: 'land' }
  | { type: 'fix' }
  | { type: 'rename' }
  | { type: 'delete' }

export const ROWS = 100
const FIXED = 'a-fixed.csv'
const list = (names: readonly string[]) => names.join(' and ')

const inFolder = (s: CopyState, name: string) => s.folder.find((f) => f.name === name)
const repaired = (s: CopyState) => inFolder(s, 'a.csv')?.right || inFolder(s, FIXED) !== undefined

/** Copies that finance should not see: wrong amounts that a fix exists for, and second copies. */
export function badLoads(s: CopyState): Load[] {
  const seen = new Set<string>()
  return s.table.filter((l) => {
    const key = l.file === FIXED ? 'a.csv' : l.file
    if (!l.right && repaired(s)) return true
    if (seen.has(key)) return true
    seen.add(key)
    return false
  })
}

function runCopy(s: CopyState, kind: Kind) {
  const asked = kind === 'files' ? s.folder.filter((f) => f.name === 'a.csv') : s.folder
  const force = kind === 'force' || kind === 'files'
  const loaded = asked.filter((f) => force || !s.ledger.includes(f.name))
  const skipped = asked.filter((f) => !loaded.includes(f)).map((f) => f.name)
  const names = loaded.map((f) => f.name)
  const runs = s.runs + 1
  if (kind === 'crash')
    return {
      state: { ...s, runs, last: { kind, loaded: [], skipped } },
      note: `Run ${runs} reads ${list(names)} and dies before its commit. The table and the record change together or not at all, so nothing is loaded and ${names.length === 1 ? 'the file is' : 'the files are'} still new.`,
    }
  const state: CopyState = {
    ...s,
    runs,
    ledger: [...s.ledger, ...names.filter((n) => !s.ledger.includes(n))],
    table: [...s.table, ...loaded.map((f) => ({ file: f.name, right: f.right, run: runs }))],
    last: { kind, loaded: names, skipped },
  }
  // The fix is in the folder, but the table never got it.
  const missed =
    skipped.includes('a.csv') &&
    inFolder(s, 'a.csv')?.right &&
    s.table.some((l) => l.file === 'a.csv' && !l.right)
  const count = `${names.length} file${names.length === 1 ? '' : 's'}`
  const already = s.table.length * ROWS
  return {
    state,
    note:
      kind === 'force'
        ? `Run ${runs} with force does not look at the record and loads all ${count}, ${names.length * ROWS} rows${already > 0 ? ` beside the ${already} that were there` : ''}.`
        : kind === 'files'
          ? `Run ${runs} loads only a.csv${s.ledger.includes('a.csv') ? ', and force lets it in although its name is recorded' : ', the one name in FILES'}.`
          : names.length === 0
            ? `Run ${runs} finds every name in the record and loads nothing.${missed ? ' The fixed a.csv is skipped too: only its name counts.' : ' That is why a second run is safe.'}`
            : `Run ${runs} loads ${list(names)} and records ${names.length === 1 ? 'it' : 'them'} in the same commit.${skipped.length > 0 ? ` ${skipped.length} known ${skipped.length === 1 ? 'file is' : 'files are'} skipped.` : ''}`,
  }
}

function step(s: CopyState, event: CopyEvent) {
  switch (event.type) {
    case 'run':
      if (event.kind === 'files' && !inFolder(s, 'a.csv')?.right) return null
      if (event.kind === 'crash' && s.folder.every((f) => s.ledger.includes(f.name))) return null
      return runCopy(s, event.kind)
    case 'land':
      if (inFolder(s, 'c.csv')) return null
      return {
        state: { ...s, folder: [...s.folder, { name: 'c.csv', right: true }], last: null },
        note: 'c.csv lands. Its name is not in the record, so it counts as new.',
      }
    case 'fix':
      if (repaired(s)) return null
      return {
        state: {
          ...s,
          folder: s.folder.map((f) => (f.name === 'a.csv' ? { ...f, right: true } : f)),
          last: null,
        },
        note: `The partner corrects the amounts and uploads a.csv again under the same name.${s.ledger.includes('a.csv') ? ' The record already has that name.' : ''}`,
      }
    case 'rename':
      if (repaired(s)) return null
      return {
        state: { ...s, folder: [...s.folder, { name: FIXED, right: true }], last: null },
        note: `The partner uploads the corrected file as ${FIXED}. That is a new name, so the next run will load it. Rows from a.csv do not go away by themselves.`,
      }
    case 'delete':
      if (!s.table.some((l) => l.file === 'a.csv')) return null
      return {
        state: { ...s, table: s.table.filter((l) => l.file !== 'a.csv'), last: null },
        note: 'DELETE removes the rows of a.csv from the table. The record does not change: a.csv still counts as loaded.',
      }
  }
}

const run: CopyEvent = { type: 'run', kind: 'normal' }

export const MACHINE = predictOnce<CopyState, CopyEvent>(
  {
    initial: {
      folder: [
        { name: 'a.csv', right: false },
        { name: 'b.csv', right: true },
      ],
      ledger: [],
      table: [],
      runs: 0,
      last: null,
    },
    intro:
      'Two files wait in the folder. The partner does not know it yet, but the amounts in a.csv are wrong. Step forward to run the job.',
    step,
    next: (s) => {
      if (s.folder.some((f) => !s.ledger.includes(f.name))) return run
      if (s.runs < 2) return run
      if (!inFolder(s, 'c.csv')) return { type: 'land' }
      if (!repaired(s)) return { type: 'fix' }
      // Forward repairs a.csv only; a second copy of another file is left as it is.
      const loaded = s.table.some((l) => l.file === 'a.csv')
      const wrong = badLoads(s).some((l) => l.file === 'a.csv')
      if (loaded && !wrong) return null
      if (inFolder(s, FIXED)) return wrong ? { type: 'delete' } : null
      if (!loaded) return { type: 'run', kind: 'files' }
      return s.last === null ? run : { type: 'delete' }
    },
  },
  {
    ask: (s, after) => {
      if (
        s.last !== null ||
        !inFolder(s, 'a.csv')?.right ||
        !s.table.some((l) => l.file === 'a.csv')
      )
        return null
      const next = after(run)
      if (!next) return null
      const SKIP = 'It skips a.csv'
      const ADD = 'It adds the fixed rows beside the old ones'
      return {
        text: 'the fixed a.csv has the same name as before. What does a normal run do?',
        options: ['It replaces the old rows', ADD, SKIP],
        answer: next.last?.skipped.includes('a.csv') ? SKIP : ADD,
        why: 'COPY INTO asks only if the name was loaded before, not if the content changed.',
      }
    },
    decides: (event) => event.type === 'run' && event.kind === 'normal',
  },
)

export function code(event: { type: string } | null, s: CopyState): string[] {
  if (event?.type === 'delete') return ['DELETE FROM payments', "WHERE _source_file = 'a.csv';"]
  const kind = s.last?.kind ?? 'normal'
  return [
    'COPY INTO payments',
    'FROM (SELECT *,',
    '    _metadata.file_name',
    '      AS _source_file',
    '  FROM',
    "  '/Volumes/main/raw/payments/')",
    'FILEFORMAT = CSV',
    ...(kind === 'files' ? ["FILES = ('a.csv')"] : []),
    'FORMAT_OPTIONS (',
    kind === 'force' || kind === 'files' ? "  'header' = 'true')" : "  'header' = 'true');",
    ...(kind === 'force' || kind === 'files' ? ["COPY_OPTIONS ('force' = 'true');"] : []),
  ]
}
