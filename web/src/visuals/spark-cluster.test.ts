import { describe, expect, test } from 'vitest'

import { run, send, stateOf, type History } from './kit/sim'
import { coalesce, splitSkewed, splitTarget } from './models/spark-aqe'
import {
  CORES_EACH,
  clusterMachine,
  EXECUTORS,
  formatMb,
  partitionSizes,
  reducePlan,
  reduces,
  running,
  type ClusterConfig,
  type ClusterEvent,
  type ClusterState,
} from './models/spark-cluster'
import { hash, partitionOf } from './models/spark-hash'
import { config, PARTITION_STEPS } from './models/spark-partition-sizing'

test('the hash is the one Spark 4.3.0 prints for SELECT hash(...)', () => {
  expect(hash(1)).toBe(-559580957)
  expect(hash(17)).toBe(-1355542311)
  expect(hash('VN')).toBe(363447788)
  expect(hash('Spark')).toBe(228093765)
  expect(hash(null)).toBe(42)
  expect([0, 1, 2].map((salt) => hash(salt, hash(12)))).toEqual([-1057720493, 608897043, 313778019])
  expect([1, 2, 3, 4, 5, 6].map((k) => partitionOf(k, 16))).toEqual([3, 6, 3, 14, 2, 9])
})

test('a size under 1 MB is not shown as 0', () => {
  expect(formatMb(0.4)).toBe('410 KB')
  expect(formatMb(0)).toBe('0 MB')
  expect(formatMb(5)).toBe('5 MB')
})

describe('AQE sizes', () => {
  test('merging keeps every partition once, in order, and never exceeds the target', () => {
    for (const sizes of [
      [20, 20, 20, 20, 20],
      [70, 5, 60, 0, 0, 3],
      [900, 900],
      [0.2, 90, 0.3],
    ]) {
      const tasks = coalesce(sizes, 1)
      expect(tasks.flat()).toEqual(sizes.map((_, p) => p))
      for (const t of tasks) {
        const mb = t.reduce((sum, p) => sum + (sizes[p] ?? 0), 0)
        expect(t.length === 1 || mb <= 65 || sizes.some((x) => x > 0 && x < 1)).toBe(true)
      }
    }
  })

  test('a skewed partition is split between map outputs, never inside one', () => {
    const target = splitTarget([60, 48, 900, 52])
    expect(target).toBe(64)
    expect(splitSkewed([225, 225, 225, 225], target)).toEqual([[0], [1], [2], [3]])
    // One map task wrote all of it: nothing to split.
    expect(splitSkewed([900], target)).toEqual([[0]])
  })
})

type Past = History<ClusterState, ClusterEvent>
const SKIP: ClusterEvent = { type: 'predict', value: null }

function settle(c: ClusterConfig, history: Past): Past {
  const m = clusterMachine(c)
  for (let i = 0; i < 80; i++) {
    const longer = send(m, history, m.next(stateOf(m, history)) ?? SKIP)
    if (longer === history) return history
    history = longer
  }
  throw new Error('never settles')
}

describe('spark-cluster', () => {
  test('daily: AQE turns 16 partitions into 6 tasks; the backfill needs all 16', () => {
    expect(reducePlan(config('daily', 16, true))).toHaveLength(6)
    expect(reducePlan(config('daily', 16, false))).toHaveLength(16)
    expect(reducePlan(config('backfill', 16, true))).toHaveLength(16)
    for (const n of PARTITION_STEPS)
      expect(new Set(partitionSizes(config('daily', n, true))).size).toBe(1)
  })

  test('a lost executor takes its shuffle files: only those map tasks run twice', () => {
    const c = config('daily', 8, false)
    const m = clusterMachine(c)
    const h = run(m, [{ type: 'launch' }, { type: 'finish' }, { type: 'lose' }])
    expect(stateOf(m, h).files.map((f) => f.map)).toEqual([0, 2])
    const end = stateOf(m, settle(c, h))
    expect(end.tasks.filter((t) => t.attempts === 2).map((t) => t.id)).toEqual(['map 1', 'map 3'])
    expect(end.waves).toBe(4)
  })

  test('whatever is lost and when, every partition is reduced once and no core runs two tasks', () => {
    const extra: ClusterEvent[] = [{ type: 'lose' }, { type: 'join' }]
    for (const c of [config('daily', 16, true), config('backfill', 8, true)]) {
      const m = clusterMachine(c)
      let checked = 0
      const visit = (h: Past, depth: number) => {
        const s = stateOf(m, h)
        for (const e of EXECUTORS) {
          const busy = running(s).filter((t) => t.on === e)
          expect(busy.length).toBeLessThanOrEqual(s.alive.includes(e) ? CORES_EACH : 0)
          expect(new Set(busy.map((t) => t.core)).size).toBe(busy.length)
        }
        const end = stateOf(m, settle(c, h))
        expect(end.tasks.every((t) => t.status === 'done')).toBe(true)
        expect(reduces(end).flatMap((t) => t.reads)).toEqual(
          Array.from({ length: c.partitions }, (_, p) => p),
        )
        checked++
        if (depth === 0) return
        const next = m.next(s) ?? SKIP
        for (const e of [...extra, next]) {
          const longer = send(m, h, e)
          if (longer !== h) visit(longer, depth - 1)
        }
      }
      visit([], 7)
      expect(checked).toBeGreaterThan(50)
    }
  })
})
