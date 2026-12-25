// Small views for the Learn steps of the lakehouse lesson. Checked against
// https://iceberg.apache.org/spec/ (what the catalog, metadata and storage hold),
// https://iceberg.apache.org/docs/latest/spark-queries/ (metadata tables) and
// https://iceberg.apache.org/docs/latest/maintenance/. All numbers are examples.
import type { Machine } from '../kit/sim'

// ---------- One query through the layers ----------

export type Engine = 'Trino' | 'DuckDB'
export interface LayerState {
  engine: Engine
  /** How many layers have answered. */
  depth: number
}
export type LayerEvent = { type: 'next' } | { type: 'swap' }

export const LAYERS = [
  { name: 'Catalog: REST', holds: 'orders → 00005.json' },
  { name: 'Table format: Iceberg', holds: 'snapshot 71 → 40 data files' },
  { name: 'Storage: MinIO', holds: '40 Parquet files' },
] as const
const LAYER_NOTES = [
  'asks the catalog for the table orders and gets the name of one metadata file.',
  'follows the Iceberg metadata from there and knows the snapshot, the schema and 40 files.',
  'reads the 40 Parquet files from MinIO and computes the result.',
]

export const LAYER_WALK: Machine<LayerState, LayerEvent> = {
  initial: { engine: 'Trino', depth: 0 },
  intro: 'A dashboard query on orders reaches Trino. Follow it down, then swap the engine.',
  step: (s, event) => {
    if (event.type === 'swap') {
      const engine = s.engine === 'Trino' ? 'DuckDB' : 'Trino'
      return {
        state: { engine, depth: 0 },
        note: `${engine} runs the query now. It uses the same catalog and the same files. Nothing was copied or converted.`,
      }
    }
    const note = LAYER_NOTES[s.depth]
    return note ? { state: { ...s, depth: s.depth + 1 }, note: `${s.engine} ${note}` } : null
  },
  next: () => null,
}

// ---------- Bronze, silver, gold ----------

export interface Payment {
  id: number
  amount: number
  status: 'paid' | 'refunded'
}
export interface MedallionState {
  /** The gold job: the bug counts every payment, refunded ones as well. */
  fixed: boolean
  silverRuns: number
  goldRuns: number
  gold: number
}
export type MedallionEvent = { type: 'fix' } | { type: 'silver' } | { type: 'gold' }

export const BRONZE = [
  { at: '09:00', id: 1, status: 'paid', amount: 20 },
  { at: '09:05', id: 2, status: 'paid', amount: 50 },
  { at: '09:10', id: 2, status: 'refunded', amount: 50 },
] as const
/** One row per payment, with its newest status. */
export const SILVER: readonly Payment[] = BRONZE.filter(
  (e) => !BRONZE.some((o) => o.id === e.id && o.at > e.at),
)
export const revenue = (fixed: boolean) =>
  SILVER.filter((p) => !fixed || p.status === 'paid').reduce((n, p) => n + p.amount, 0)
export const RIGHT = revenue(true)

export const MEDALLION: Machine<MedallionState, MedallionEvent> = {
  initial: { fixed: false, silverRuns: 0, goldRuns: 0, gold: revenue(false) },
  intro:
    'The dashboard shows too much revenue: the gold job also counts refunded payments. Which tables must be built again?',
  step: (s, event) => {
    switch (event.type) {
      case 'fix':
        if (s.fixed) return null
        return {
          state: { ...s, fixed: true },
          note: 'The code now counts only paid payments. The tables have not changed yet.',
        }
      case 'silver':
        if (s.silverRuns > 0) return null
        return {
          state: { ...s, silverRuns: 1 },
          note: 'The same two rows come out: silver was right all along. This work was not needed, and gold has not changed.',
        }
      case 'gold': {
        if (s.gold === RIGHT || (!s.fixed && s.goldRuns > 0)) return null
        const gold = revenue(s.fixed)
        return {
          state: { ...s, gold, goldRuns: s.goldRuns + 1 },
          note: s.fixed
            ? `Gold is built again from the layer below it: revenue is ${gold}, and the dashboard is right.`
            : `The job still has its bug, so the same input gives ${gold} again.`,
        }
      }
    }
  },
  next: () => null,
}

// ---------- From a number to a job ----------

export type Symptom = 'files' | 'snapshots' | 'manifests' | 'orphans'
export const SYMPTOMS: Record<
  Symptom,
  { label: string; sql: readonly string[]; output: readonly string[]; job: string; why: string }
> = {
  files: {
    label: 'File size',
    sql: [
      'SELECT count(*) AS files,',
      '  avg(file_size_in_bytes) / 1e6',
      '    AS avg_mb',
      'FROM clickstream.files;',
    ],
    output: ['files    avg_mb', '80640    2.1'],
    job: 'rewrite_data_files',
    why: 'Many files of 2 MB, where the target is 512 MB. Every query opens far too many.',
  },
  snapshots: {
    label: 'Snapshots',
    sql: [
      'SELECT count(*) AS snapshots,',
      '  min(committed_at) AS oldest',
      'FROM clickstream.snapshots;',
    ],
    output: ['snapshots  oldest', '80640      2026-10-10 00:01'],
    job: 'expire_snapshots',
    why: 'Eight weeks of snapshots, one a minute. All the files they list are still stored.',
  },
  manifests: {
    label: 'Manifests',
    sql: [
      'SELECT count(*) AS manifests,',
      '  avg(length) / 1e3 AS avg_kb',
      'FROM clickstream.manifests;',
    ],
    output: ['manifests  avg_kb', '9200       8.4'],
    job: 'rewrite_manifests',
    why: 'Thousands of tiny manifests, where the target is 8 MB. Planning opens them one by one.',
  },
  orphans: {
    label: 'Orphans',
    sql: [
      'CALL system.remove_orphan_files(',
      "  table => 'sales.clickstream',",
      '  dry_run => true);',
    ],
    output: ['orphan_file_location', '…/data/7f3a.parquet', '… 812 rows'],
    job: 'remove_orphan_files',
    why: 'A dry run lists 812 files that no snapshot lists: leftovers of failed writes. It deletes nothing yet.',
  },
}

// ---------- How many commits fit ----------

export type Batch = 'order' | 'minute' | 'hour'
export const ORDERS_PER_SECOND = 300
/** Example: one commit writes files and metadata and swaps the pointer in about 2 seconds. */
export const COMMIT_SECONDS = 2
const SECONDS: Record<Batch, number> = { order: 1 / ORDERS_PER_SECOND, minute: 60, hour: 3600 }

export function commitLoad(batch: Batch) {
  const every = SECONDS[batch]
  return {
    perDay: Math.round(86_400 / every),
    /** Seconds of commit work that arrive per second. Above 1 the queue only grows. */
    busy: COMMIT_SECONDS / every,
    rows: Math.round(ORDERS_PER_SECOND * every),
  }
}
