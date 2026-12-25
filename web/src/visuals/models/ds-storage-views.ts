// Small views for "Storage apart from compute". Checked against
// https://docs.starrocks.io/docs/introduction/Architecture/ (shared-nothing and shared-data),
// https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance-guidelines.html
// (latency per request, parallel requests) and https://iceberg.apache.org/spec/#metastore-tables
// (a commit swaps the pointer to the current metadata file). Numbers are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. What a new node costs ----------

export const TABLETS = 12
const TABLET_GB = 50
export type Kind = 'nothing' | 'data'
export interface GrowState {
  nodes: number
  moved: number
}
export interface GrowEvent {
  type: 'add'
}
export const grow = (kind: Kind): Machine<GrowState, GrowEvent> => ({
  initial: { nodes: 2, moved: 0 },
  intro:
    kind === 'nothing'
      ? `Two nodes store ${TABLETS} tablets of ${TABLET_GB} GB on their own disks. Add a node and see what has to move.`
      : `The ${TABLETS} tablets are in object storage, and two nodes read them. Add a node and see what has to move.`,
  step(s) {
    if (s.nodes === 4) return null
    const nodes = s.nodes + 1
    const share = TABLETS / nodes
    const moved = kind === 'nothing' ? share * TABLET_GB : 0
    return {
      state: { nodes, moved },
      note:
        kind === 'nothing'
          ? `Node ${nodes} is empty, so ${share} tablets are copied to its disk: ${moved} GB. Until that is done, it helps little.`
          : `Node ${nodes} is registered and reads its ${share} tablets from object storage. Nothing is copied before it can work.`,
    }
  },
  next: () => ({ type: 'add' }),
})

// ---------- 2. Requests cost time, not only bytes ----------

const TABLE_MB = 4096
export const FILE_SIZES_MB = [0.125, 1, 16, 128] as const
export const PARALLEL = 32
export function scan(fileMb: number) {
  const files = TABLE_MB / fileMb
  return { files, waiting: Math.ceil(files / PARALLEL) * 0.04, transfer: TABLE_MB / 1024 }
}

// ---------- 3. The pointer decides what a table is ----------

export interface PointerState {
  /** Newest metadata file in object storage, and the one the catalog points to. */
  written: number
  current: number
  read: number | null
}
export interface PointerEvent {
  type: 'write' | 'commit' | 'query'
}
export const POINTER: Machine<PointerState, PointerEvent> = {
  initial: { written: 7, current: 7, read: null },
  intro:
    'Spark is about to add orders, and StarRocks reads the table. Both ask Polaris which metadata file is current. Query before and after each step.',
  step(s, e) {
    if (e.type === 'query')
      return {
        state: { ...s, read: s.current },
        note: `StarRocks asks Polaris, gets v${s.current} and reads the files listed there.${s.written > s.current ? ` v${s.written} is in the bucket too, but it is not part of the table yet.` : ''}`,
      }
    if (e.type === 'write') {
      if (s.written > s.current || s.written >= 12) return null
      return {
        state: { ...s, written: s.written + 1 },
        note: `Spark writes new data files and metadata file v${s.written + 1}. The catalog still points to v${s.current}, so for everyone else nothing has changed.`,
      }
    }
    if (s.written === s.current) return null
    return {
      state: { ...s, current: s.written },
      note: `Spark commits: Polaris moves its pointer from v${s.current} to v${s.written} in one step. The next query that asks Polaris sees the new orders.`,
    }
  },
  next: (s) => ({ type: s.written > s.current ? 'commit' : 'write' }),
}

// ---------- 4. A few misses cost most of the time ----------

export const SCAN_GB = 20
export function hitRate(percent: number) {
  const hot = (SCAN_GB * percent) / 100
  return { cache: hot / 2, remote: (SCAN_GB - hot) / 0.5 }
}

// ---------- 5. More nodes, the same work ----------

export const SPLITS = 12
export const PLAN_S = 5
export function scale(nodes: number) {
  const seconds = PLAN_S + Math.ceil(SPLITS / nodes) * 30
  return { seconds, nodeSeconds: seconds * nodes, idle: Math.max(0, nodes - SPLITS) }
}
