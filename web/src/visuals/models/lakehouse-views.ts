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

export interface Event {
  order: number
  amount: number
  at: string
}
export interface MedallionState {
  /** The job code: the bug keeps the first event of an order instead of the last. */
  fixed: boolean
  silver: readonly Event[]
  gold: number
}
export type MedallionEvent = { type: 'fix' } | { type: 'silver' } | { type: 'gold' }

export const BRONZE: readonly Event[] = [
  { order: 1, amount: 20, at: '09:00' },
  { order: 2, amount: 50, at: '09:05' },
  { order: 1, amount: 35, at: '09:10' },
]
export const silverOf = (fixed: boolean): Event[] =>
  BRONZE.filter(
    (e) => !BRONZE.some((o) => o.order === e.order && (fixed ? o.at > e.at : o.at < e.at)),
  ).sort((a, b) => a.order - b.order)
export const revenue = (rows: readonly Event[]) => rows.reduce((n, e) => n + e.amount, 0)
export const RIGHT = revenue(silverOf(true))

export const MEDALLION: Machine<MedallionState, MedallionEvent> = {
  initial: { fixed: false, silver: silverOf(false), gold: revenue(silverOf(false)) },
  intro:
    'Order 1 was changed from 20 to 35. A bug in the silver job keeps the first event of each order, so gold is wrong too.',
  step: (s, event) => {
    switch (event.type) {
      case 'fix':
        if (s.fixed) return null
        return {
          state: { ...s, fixed: true },
          note: 'The code now keeps the last event of each order. The tables have not changed yet.',
        }
      case 'silver': {
        const silver = silverOf(s.fixed)
        if (revenue(silver) === revenue(s.silver)) return null
        return {
          state: { ...s, silver },
          note: 'Silver is rebuilt from bronze, which still has every raw event. The source was not asked. Gold still shows the old sum.',
        }
      }
      case 'gold': {
        const gold = revenue(s.silver)
        if (gold === s.gold) return null
        return {
          state: { ...s, gold },
          note: `Gold is rebuilt from silver: revenue is ${gold}, and the dashboard is right again.`,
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
