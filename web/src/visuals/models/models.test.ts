import { describe, expect, test } from 'vitest'

import {
  bytesRead,
  captions,
  COLUMNS,
  dateRange,
  dayName,
  formatBytes,
  keeps,
  neededColumns,
  ROW_GROUPS,
  SIZES,
  totalBytes,
} from './parquet-explorer'
import { CAPTIONS, COUNTRIES, OWNER, PARTIAL_COUNT, partialCounts, ROWS } from './spark-shuffle'
import { formatSeconds, seconds, simulate, SPLIT_INTO } from './spark-skew-sim'

describe('spark-shuffle model', () => {
  test('24 rows become 16 partial counts with the same totals', () => {
    expect(ROWS).toBe(24)
    expect(PARTIAL_COUNT).toBe(16)
    const totals = new Map<string, number>()
    for (const m of partialCounts()) for (const [c, n] of m) totals.set(c, (totals.get(c) ?? 0) + n)
    expect([...totals.values()].reduce((a, b) => a + b, 0)).toBe(24)
    expect(totals.get('VN')).toBe(8)
  })

  test('every country has exactly one reduce task', () => {
    for (const c of COUNTRIES) expect([0, 1, 2]).toContain(OWNER[c])
  })

  test('captions use the computed numbers', () => {
    expect(CAPTIONS[1]).toContain('24 rows become 16 partial counts')
  })
})

describe('spark-skew-sim model', () => {
  test('without AQE the hot task sets the stage time', () => {
    const { tasks, stage, split } = simulate(0.6, false)
    expect(split).toBe(false)
    expect(tasks[0]).toMatchObject({ name: 'Task 0', hot: true, seconds: 720 })
    expect(stage).toBe(720)
  })

  test('AQE splits a skewed partition into SPLIT_INTO tasks', () => {
    const { tasks, stage, split } = simulate(0.6, true)
    expect(split).toBe(true)
    expect(tasks.filter((t) => t.name.startsWith('Task 0'))).toHaveLength(SPLIT_INTO)
    expect(tasks.some((t) => t.hot)).toBe(false)
    expect(stage).toBe(180)
  })

  test('below the threshold nothing is skewed or split', () => {
    const { tasks, split } = simulate(0.01, true)
    expect(split).toBe(false)
    expect(tasks.some((t) => t.hot)).toBe(false)
  })

  test('times are at least one second and format as minutes', () => {
    expect(seconds(0)).toBe(1)
    expect(formatSeconds(45)).toBe('45 s')
    expect(formatSeconds(720)).toBe('12 min 0 s')
  })
})

describe('parquet-explorer model', () => {
  test('sorted row groups cover the year in order, sharing at most a boundary day', () => {
    let prevMax = 0
    for (let rg = 0; rg < ROW_GROUPS; rg++) {
      const [min, max] = dateRange('sorted', rg)
      expect(min - prevMax).toBeGreaterThanOrEqual(0)
      expect(min - prevMax).toBeLessThanOrEqual(1)
      expect(max).toBeGreaterThan(min)
      prevMax = max
    }
    expect(dateRange('sorted', 0)[0]).toBe(0)
    expect(prevMax).toBe(364)
  })

  test('a sorted file keeps one row group for a day; a random file keeps all', () => {
    const kept = (order: 'sorted' | 'random') =>
      Array.from({ length: ROW_GROUPS }, (_, rg) => keeps(order, rg, 100)).filter(Boolean).length
    expect(kept('sorted')).toBe(1)
    expect(kept('random')).toBe(ROW_GROUPS)
  })

  test('the filter column is always read', () => {
    expect(neededColumns(new Set(['amount']))).toEqual(new Set(['amount', 'event_date']))
  })

  test('bytes read grow by step and stay far below the file size when sorted', () => {
    const cols = new Set(['amount'] as const)
    expect(bytesRead('sorted', 100, cols, 0)).toBe(0)
    expect(bytesRead('sorted', 100, cols, 1)).toBe(8)
    expect(bytesRead('sorted', 100, cols, 2)).toBe(8 + SIZES.sorted.footer)
    const sorted = bytesRead('sorted', 100, cols, 5)
    expect(sorted).toBe(8 + SIZES.sorted.footer + SIZES.sorted.amount + SIZES.sorted.event_date)
    expect(sorted / totalBytes('sorted')).toBeLessThan(0.05)
    expect(bytesRead('random', 100, cols, 5)).toBeGreaterThan(sorted * 5)
  })

  test('file size and captions agree', () => {
    const sum = COLUMNS.reduce((s, c) => s + SIZES.sorted[c], 0) * ROW_GROUPS
    expect(totalBytes('sorted')).toBe(sum + SIZES.sorted.footer + 12)
    expect(captions('sorted')[0]).toContain(formatBytes(totalBytes('sorted')))
    expect(formatBytes(totalBytes('sorted'))).toBe('9.70 MB')
  })

  test('day names', () => {
    expect(dayName(0)).toBe('Jan 1')
    expect(dayName(364)).toBe('Dec 31')
  })
})
