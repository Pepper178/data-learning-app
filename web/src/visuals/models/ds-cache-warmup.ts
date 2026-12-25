// One query over four files in object storage, read by StarRocks compute nodes (CNs) that keep a
// local disk cache. Checked against
// https://github.com/StarRocks/starrocks/blob/main/docs/en/data_source/data_cache/data_cache.md
// (a miss is fetched from remote storage and kept locally; LRU or segmented LRU eviction; a query
// over all partitions or all columns is not cached), .../docs/en/using_starrocks/caching/
// block_cache.md (the cache lies under storage_root_path) and HDFSBackendSelector.java (files are
// assigned to nodes by consistent hashing, so a new node takes over a few files only).
//
// Simplified on purpose:
// - StarRocks caches blocks of about 1 MB; here a file of 3 GB is cached or evicted whole.
// - Plain LRU, and the cache is filled before the next read.
// - Example speeds per CN: 0.5 GB/s from object storage, 2 GB/s from the local disk.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export const FILES = ['2026-01', '2026-02', '2026-03', '2026-04'] as const
export const FILE_GB = 3
const S3_S = 6
const CACHE_S = 1.5
export const MAX_CNS = 4
const MAX_RUNS = 8
export type CacheGb = 0 | 6 | 24

/** Which CN reads which file: a new CN takes files over, the others stay where they were. */
const ASSIGNED: Record<number, readonly number[]> = {
  1: [0, 0, 0, 0],
  2: [0, 1, 0, 1],
  3: [0, 1, 2, 1],
  4: [0, 1, 2, 3],
}

export interface Node {
  /** File indexes, least recently used first. */
  cache: readonly number[]
  /** The file read in this step, and where it came from. */
  read: { file: number; hit: boolean } | null
  evicted: number | null
  /** Seconds of work in the current run. */
  busy: number
}
export interface Run {
  hits: number
  seconds: number
  cns: number
}
export interface CacheState {
  nodes: readonly Node[]
  /** Files read in the current run, or null between runs. */
  run: { done: readonly number[]; hits: number } | null
  runs: readonly Run[]
}
export interface CacheEvent {
  /** `restart` keeps the volume that holds the cache; `replace` brings new machines. */
  type: 'read' | 'add' | 'remove' | 'restart' | 'replace'
}

const EMPTY: Node = { cache: [], read: null, evicted: null, busy: 0 }
export const capacity = (cacheGb: CacheGb) => cacheGb / FILE_GB
export const assigned = (cns: number, cn: number) =>
  FILES.flatMap((_, f) => (ASSIGNED[cns]?.[f] === cn ? [f] : []))
const list = (files: readonly number[]) => {
  const names = files.map((f) => FILES[f] ?? '')
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
const idle = (n: Node): Node => ({ ...n, read: null, evicted: null, busy: 0 })

function readFile(node: Node, f: number, slots: number): Node {
  const hit = node.cache.includes(f)
  const cache = slots === 0 ? [] : [...node.cache.filter((x) => x !== f), f]
  const evicted = cache.length > slots ? (cache.shift() ?? null) : null
  return { cache, read: { file: f, hit }, evicted, busy: node.busy + (hit ? CACHE_S : S3_S) }
}

function warmup(cacheGb: CacheGb): Machine<CacheState, CacheEvent> {
  const slots = capacity(cacheGb)

  function read(s: CacheState) {
    if (s.run === null && s.runs.length >= MAX_RUNS) return null
    const cns = s.nodes.length
    const run = s.run ?? { done: [], hits: 0 }
    const nodes = s.nodes.map((n, cn) => {
      const next = assigned(cns, cn).find((f) => !run.done.includes(f))
      const clean = { ...idle(n), busy: s.run === null ? 0 : n.busy }
      return next === undefined ? clean : readFile(clean, next, slots)
    })
    const reads = nodes.flatMap((n) => (n.read ? [n.read] : []))
    const warm = reads.filter((r) => r.hit).map((r) => r.file)
    const cold = reads.filter((r) => !r.hit).map((r) => r.file)
    const evicted = nodes.flatMap((n) => (n.evicted === null ? [] : [n.evicted]))
    const done = [...run.done, ...reads.map((r) => r.file)]
    const hits = run.hits + warm.length
    const over = done.length === FILES.length
    const seconds = Math.max(...nodes.map((n) => n.busy))
    const one = cold.length === 1
    return {
      state: {
        nodes,
        run: over ? null : { done, hits },
        runs: over ? [...s.runs, { hits, seconds, cns }] : s.runs,
      },
      note: [
        warm.length > 0 && `From the local disk: ${list(warm)}.`,
        cold.length > 0 &&
          `From object storage: ${list(cold)}${slots === 0 ? '' : one ? ', which is now kept in the cache' : ', which are now kept in the caches'}.`,
        evicted.length > 0 &&
          `The cache is full, so ${list(evicted)} ${evicted.length === 1 ? 'has' : 'have'} to go: used longest ago.`,
        over &&
          `Run ${s.runs.length + 1} is done: ${hits} of ${FILES.length} files from the cache, ${seconds} s.`,
      ]
        .filter(Boolean)
        .join(' '),
    }
  }

  return {
    initial: { nodes: [EMPTY], run: null, runs: [] },
    intro: `The query needs all four files, ${FILES.length * FILE_GB} GB. One compute node reads them from object storage, and nothing is cached yet. Press Forward to read the first file.`,
    step(s, e) {
      if (e.type === 'read') return read(s)
      if (s.run !== null) return null
      const cns = s.nodes.length
      switch (e.type) {
        case 'add':
          if (cns >= MAX_CNS) return null
          return {
            state: { ...s, nodes: [...s.nodes.map(idle), EMPTY] },
            note: `CN ${cns + 1} joins. No file is copied to it first: from now on it reads ${list(assigned(cns + 1, cns))}.${slots === 0 ? '' : ' Its cache starts empty.'}`,
          }
        case 'remove':
          if (cns === 1) return null
          return {
            state: { ...s, nodes: s.nodes.slice(0, -1).map(idle) },
            note: `CN ${cns} leaves, and its cache with it. All four files are still in object storage, and the other nodes read its share from now on.`,
          }
        case 'restart':
          return {
            state: { ...s, nodes: s.nodes.map(idle) },
            note:
              slots === 0
                ? 'The nodes restart. There is no cache to keep.'
                : 'The nodes restart. The cache is on a volume, so whatever was in it is still there.',
          }
        case 'replace':
          return {
            state: { ...s, nodes: s.nodes.map(() => EMPTY) },
            note: 'New machines with empty disks replace the nodes. No data is lost, but the next run is cold.',
          }
      }
    },
    next(s) {
      if (s.run !== null || s.runs.length < 2) return { type: 'read' }
      if (s.runs.at(-1)?.hits === FILES.length || s.runs.length >= 6) return null
      return { type: s.nodes.length === 1 ? 'add' : 'read' }
    },
  }
}

export function machine(cacheGb: CacheGb) {
  const m = warmup(cacheGb)
  /** Hits of the current or next run, played to its end. */
  const hitsOf = (s: CacheState) => {
    let now = s
    do {
      const out = m.step(now, { type: 'read' })
      if (!out) return 0
      now = out.state
    } while (now.run !== null)
    return now.runs.at(-1)?.hits ?? 0
  }
  const ask = (s: CacheState): Ask | null => {
    if (s.runs.length !== 1) return null
    const hits = hitsOf(s)
    const answer = `${hits} of 4`
    const share = Math.max(...s.nodes.map((_, cn) => assigned(s.nodes.length, cn).length))
    return {
      text: 'how many files will run 2 find in the cache?',
      options: [...new Set(['0 of 4', '2 of 4', answer, '4 of 4'])],
      answer,
      why:
        hits === FILES.length
          ? 'Every node can keep all the files it reads.'
          : cacheGb === 0
            ? 'Without a cache every run reads object storage.'
            : hits === 0 && share > capacity(cacheGb)
              ? 'A node that reads more files than it can keep evicts each one just before it needs it again.'
              : 'A file is a hit only if it is still on its node when the run gets to it.',
    }
  }
  return predictOnce(m, {
    ask,
    decides: (e, s) => m.step(s, e)?.state.runs.length === 2,
    place: 'caches',
  })
}

export function code(cacheGb: CacheGb): string[] {
  return [
    '-- the query, the same every time',
    'SELECT order_status, count(*)',
    'FROM marts.fct_orders',
    "WHERE order_date >= '2026-01-01'",
    'GROUP BY 1;',
    '# cn.conf',
    ...(cacheGb === 0
      ? ['datacache_enable = false']
      : [
          'storage_root_path =',
          '  ${STARROCKS_HOME}/storage',
          `datacache_disk_size = ${cacheGb}G`,
        ]),
    '-- one more compute node',
    'ALTER SYSTEM ADD COMPUTE NODE',
    '  "starrocks-cn-1:9050";',
  ]
}
export function currentLines(cacheGb: CacheGb, event: { type: string } | null): number[] {
  const last = code(cacheGb).length - 1
  if (event?.type === 'read') return [1, 2, 3, 4]
  if (event?.type === 'add') return [last - 1, last]
  if (event?.type === 'restart' || event?.type === 'replace') return cacheGb === 0 ? [6] : [6, 7]
  return []
}
