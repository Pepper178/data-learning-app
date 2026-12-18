// A Delta table's log, commit by commit, for a table without deletion vectors (with them,
// UPDATE and DELETE mark rows in a side file instead of removing whole files). Simplified from the Delta Lake and Databricks docs:
// every commit is a JSON file in _delta_log that adds and removes data files; a version is the
// set of files live after that commit. Time travel reads an older set; RESTORE commits that set
// as a new version; VACUUM deletes files that no version inside the retention window needs
// (delta.deletedFileRetentionDuration, 7 days by default), so older versions can no longer be read.
export type Read = 'latest' | 'version1' | 'restore1'

export interface Settings {
  read: Read
  vacuum: boolean
}

export interface Commit {
  version: number | null
  sql: string
  adds: string[]
  removes: string[]
  /** Explanation of the step. */
  why: string
}

export interface Outcome {
  /** Rows the final statement returns or leaves in the table; null when it fails. */
  rows: number | null
  /** Latest version number after the last step. */
  latest: number
  /** Data files on storage at the end. */
  filesOnStorage: number
  failed?: string
}

const ROWS: Record<string, number> = { f1: 1000, f2: 1000, f3: 1000, f4: 1000, f5: 1000 }

const BASE: Commit[] = [
  {
    version: 0,
    sql: 'CREATE TABLE orders AS SELECT ...',
    adds: ['f1', 'f2', 'f3'],
    removes: [],
    why: 'Version 0: 00000.json adds three files, 3,000 orders',
  },
  {
    version: 1,
    sql: 'INSERT INTO orders SELECT ...',
    adds: ['f4'],
    removes: [],
    why: 'Version 1: 00001.json adds one file; 4,000 orders',
  },
  {
    version: 2,
    sql: "UPDATE orders SET status = 'paid' ...",
    adds: ['f5'],
    removes: ['f2'],
    why: 'Version 2: the UPDATE rewrites f2 as f5. f2 is removed from the table but stays on storage',
  },
  {
    version: 3,
    sql: "DELETE FROM orders WHERE country = 'DE'",
    adds: [],
    removes: ['f1', 'f3'],
    why: 'Version 3: a bad DELETE drops two files; 2,000 orders are left. The files stay on storage',
  },
]

export function code(s: Settings): string[] {
  const last =
    s.read === 'latest'
      ? 'SELECT count(*) FROM orders;'
      : s.read === 'version1'
        ? 'SELECT count(*) FROM orders VERSION AS OF 1;'
        : 'RESTORE TABLE orders TO VERSION AS OF 1;'
  return [
    ...BASE.map((c) => c.sql),
    s.vacuum ? 'VACUUM orders;  -- 8 days later' : '-- no VACUUM',
    last,
  ]
}

function live(upTo: number): Set<string> {
  const files = new Set<string>()
  for (const c of BASE.slice(0, upTo + 1)) {
    for (const f of c.adds) files.add(f)
    for (const f of c.removes) files.delete(f)
  }
  return files
}

const count = (files: Iterable<string>) => [...files].reduce((n, f) => n + (ROWS[f] ?? 0), 0)

export function steps(s: Settings): Commit[] {
  const vacuum: Commit = s.vacuum
    ? {
        version: null,
        sql: 'VACUUM orders',
        adds: [],
        removes: ['f1', 'f2', 'f3'],
        why: 'VACUUM, 8 days later: f1, f2 and f3 are not in the latest version and are past the 7-day retention, so they are deleted from storage',
      }
    : {
        version: null,
        sql: '-- no VACUUM',
        adds: [],
        removes: [],
        why: 'No VACUUM: every file any version needs is still on storage',
      }
  const end: Commit =
    s.read === 'latest'
      ? {
          version: null,
          sql: 'SELECT count(*) FROM orders',
          adds: [],
          removes: [],
          why: 'The latest version is version 3: 2,000 orders',
        }
      : s.read === 'version1'
        ? s.vacuum
          ? {
              version: null,
              sql: 'SELECT ... VERSION AS OF 1',
              adds: [],
              removes: [],
              why: 'Version 1 needs f1, f2 and f3, which VACUUM deleted: the read fails',
            }
          : {
              version: null,
              sql: 'SELECT ... VERSION AS OF 1',
              adds: [],
              removes: [],
              why: 'Version 1 is f1 to f4, still on storage: 4,000 orders. The table itself does not change',
            }
        : s.vacuum
          ? {
              version: null,
              sql: 'RESTORE TABLE ... VERSION AS OF 1',
              adds: [],
              removes: [],
              why: 'RESTORE needs the files of version 1, and VACUUM deleted three of them: the restore fails',
            }
          : {
              version: 4,
              sql: 'RESTORE TABLE ... VERSION AS OF 1',
              adds: ['f1', 'f2', 'f3'],
              removes: ['f5'],
              why: 'RESTORE commits version 4 with the files of version 1: 4,000 orders again, and history keeps versions 0 to 3',
            }
  return [...BASE, vacuum, end]
}

export function outcome(s: Settings): Outcome {
  const onStorage = new Set(['f1', 'f2', 'f3', 'f4', 'f5'])
  if (s.vacuum) for (const f of ['f1', 'f2', 'f3']) onStorage.delete(f)
  if (s.read === 'latest')
    return { rows: count(live(3)), latest: 3, filesOnStorage: onStorage.size }
  if (s.vacuum)
    return {
      rows: null,
      latest: 3,
      filesOnStorage: onStorage.size,
      failed: 'files of version 1 were vacuumed',
    }
  if (s.read === 'version1')
    return { rows: count(live(1)), latest: 3, filesOnStorage: onStorage.size }
  return { rows: count(live(1)), latest: 4, filesOnStorage: onStorage.size }
}
