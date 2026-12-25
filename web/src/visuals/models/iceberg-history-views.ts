// Small views for the Learn steps of the snapshots lesson. Checked against
// https://iceberg.apache.org/docs/latest/maintenance/ (orphan files and their age),
// https://iceberg.apache.org/docs/latest/branching/ (write-audit-publish) and
// UpdateSnapshotReferencesOperation at apache-iceberg-1.12.0 (fast-forward needs main to be an
// ancestor of the branch).
import { startAt, type Machine } from '../kit/sim'
import { BASE, type ExpiryEvent, type ExpiryState } from './iceberg-snapshot-expiry'

// ---------- A bad load, undone ----------

export const ROLLBACK = startAt<ExpiryState, ExpiryEvent>(
  BASE,
  [{ type: 'load' }],
  'Night 2 is loaded: snapshot 2 replaced the east file. Suppose its prices are wrong. Roll back.',
)

// ---------- Storage over many nights ----------

/** The 200 GB table of the lesson is overwritten in full every night. */
export const TABLE_GB = 200
export const KEEP_DAYS = 5

export function retain(nights: number, expire: boolean) {
  const kept = expire ? Math.min(nights, KEEP_DAYS) : nights
  return { snapshots: kept, storageGb: kept * TABLE_GB }
}
export const formatGb = (gb: number) => (gb >= 1_000 ? `${(gb / 1_000).toFixed(1)} TB` : `${gb} GB`)

// ---------- Orphan cleanup while a load is running ----------

export interface CleanupState {
  /** Files the running load has written, with their age in minutes. */
  written: number
  deleted: readonly number[]
  oldOrphan: boolean
  committed: boolean
  read: 'ok' | 'failed' | null
}
export type CleanupEvent = { type: 'clean-minute' } | { type: 'clean-days' } | { type: 'commit' }

export const CLEANUP: Machine<CleanupState, CleanupEvent> = {
  initial: { written: 3, deleted: [], oldOrphan: true, committed: false, read: null },
  intro:
    'A 2-hour load has written 3 files and will commit them at the end. lost-1 is left from a load that crashed a week ago.',
  step: (s, event) => {
    switch (event.type) {
      case 'clean-days':
        if (!s.oldOrphan) return null
        return {
          state: { ...s, oldOrphan: false },
          note: 'Only files older than 3 days are checked. lost-1 is one and no metadata lists it, so it goes. The new files are too young to be touched.',
        }
      case 'clean-minute':
        if (s.committed || s.deleted.length > 0) return null
        return {
          state: { ...s, oldOrphan: false, deleted: [1, 2, 3] },
          note: 'No metadata lists the files of the running load yet, and all are older than 1 minute. The cleanup deletes them. The load does not notice.',
        }
      case 'commit': {
        if (s.committed) return null
        const broken = s.deleted.length > 0
        return {
          state: { ...s, committed: true, read: broken ? 'failed' : 'ok' },
          note: broken
            ? 'The commit writes only metadata, so it succeeds. Now the current snapshot lists 3 files that do not exist, and every query that needs them fails.'
            : 'The commit lists the 3 files in a new snapshot. From now on no orphan cleanup touches them.',
        }
      }
    }
  },
  next: () => null,
}

// ---------- Write, audit, publish ----------

export interface BranchState {
  /** Snapshot ids by branch, oldest first. Branch audit starts at main's snapshot 7. */
  main: readonly number[]
  audit: readonly number[]
  outcome: 'published' | 'refused' | null
}
export type BranchEvent = { type: 'load' } | { type: 'other' } | { type: 'publish' }

export const BRANCH: Machine<BranchState, BranchEvent> = {
  initial: { main: [7], audit: [7], outcome: null },
  intro: 'Branch audit was just created: both names point at snapshot 7. Readers use main.',
  step: (s, event) => {
    const id = Math.max(...s.main, ...s.audit) + 1
    switch (event.type) {
      case 'load':
        if (s.audit.length > 1) return null
        return {
          state: { ...s, audit: [...s.audit, id], outcome: null },
          note: `With spark.wap.branch = audit the load commits snapshot ${id} on audit. Checks can read it there. A query on main still reads snapshot ${s.main.at(-1)}.`,
        }
      case 'other':
        if (s.main.length > 1) return null
        return {
          state: { ...s, main: [...s.main, id], outcome: null },
          note: `Another job commits snapshot ${id} straight to main. audit does not contain it.`,
        }
      case 'publish': {
        const head = s.main.at(-1) ?? 0
        if (s.audit.at(-1) === head || s.outcome === 'refused') return null
        // main moves only forward along audit's own history.
        if (!s.audit.includes(head))
          return s.audit.length > 1
            ? {
                state: { ...s, outcome: 'refused' },
                note: `Refused: main is at snapshot ${head}, which audit was not built on. Moving main to audit would drop that commit. Load again on a new branch from main.`,
              }
            : null
        return {
          state: { ...s, main: s.audit, outcome: 'published' },
          note: `main now points at snapshot ${s.audit.at(-1)}. No data was copied, and readers see the checked load all at once.`,
        }
      }
    }
  },
  next: () => null,
}
