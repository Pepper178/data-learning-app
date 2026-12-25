import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { send, stateOf, type History } from './kit/sim'
import {
  BLOCK_MB,
  CACHE_BLOCKS,
  cachedMb,
  cacheMinutes,
  code,
  containerGb,
  CORE_CHOICES,
  executionMb,
  freeMb,
  HEAPS_GB,
  LAYOUTS,
  memoryMachine,
  NEED_MB,
  NODE_GB,
  OS_GB,
  prediction,
  protectedMb,
  RESERVED_MB,
  ROWS,
  shareMb,
  spilledMb,
  spillMachine,
  unified,
  user,
  type Layout,
  type MemoryConfig,
  type MemoryEvent,
  type MemoryState,
} from './models/spark-memory-spill'
import SparkMemorySpill, {
  SparkCachePays,
  SparkExecutorLayout,
  SparkHeapParts,
  SparkOomKinds,
  SparkSpillRuns,
} from './spark-memory-spill'

const ALL: MemoryConfig[] = HEAPS_GB.flatMap((heapGb) =>
  CORE_CHOICES.map((cores) => ({ heapGb, cores })),
)
const SKIP: MemoryEvent = { type: 'predict', value: null }
const CACHE: MemoryEvent = { type: 'cache' }

/** Every state of a run in which customers is cached after `at` steps; never if negative. */
function states(c: MemoryConfig, at: number): MemoryState[] {
  const m = memoryMachine(c)
  let h: History<MemoryState, MemoryEvent> = []
  for (;;) {
    if (h.length === at) h = send(m, h, CACHE)
    const longer = send(m, h, m.next(stateOf(m, h)) ?? SKIP)
    if (longer === h) return [m.initial, ...h.map((e) => e.state)]
    h = longer
  }
}

describe('spark-memory-spill model', () => {
  test('at every moment the parts of the heap add up, and nobody has too much', () => {
    for (const c of ALL)
      for (const at of [-1, 0, 1, 2, 3])
        for (const s of states(c, at)) {
          const free = freeMb(c, s)
          expect(free).toBeGreaterThanOrEqual(0)
          expect(RESERVED_MB + user(c) + cachedMb(s) + executionMb(s) + free).toBeCloseTo(
            c.heapGb * 1_024,
          )
          expect([0, CACHE_BLOCKS]).toContain(s.cached + s.onDisk)
          // Tasks evict only what lies above the protected half.
          if (s.evicted > 0) expect(cachedMb(s) + BLOCK_MB).toBeGreaterThan(protectedMb(c))
          if (s.phase !== 'done')
            for (const t of s.tasks) expect(t.held + t.runs.reduce((a, b) => a + b, 0)).toBe(t.read)
        }
  })

  test('every run ends with all rows sorted; tasks spill exactly when 2 GB is over their share', () => {
    for (const c of ALL) {
      const end = states(c, -1).at(-1) as MemoryState
      expect(end.phase).toBe('done')
      expect(end.tasks.every((t) => t.read === NEED_MB)).toBe(true)
      expect(spilledMb(end) > 0).toBe(shareMb(c, end) < NEED_MB)
      expect(prediction(end).options).toContain(prediction(end).answer)
    }
  })

  test('8 GB of heap has a shared region of 4.6 GB; a cache and more cores shrink the share', () => {
    const c = { heapGb: 8, cores: 4 }
    expect(unified(c) / 1_024).toBeCloseTo(4.6, 1)
    const cached = states(c, 0)[1] as MemoryState
    expect(shareMb(c, cached)).toBeCloseTo(unified(c) / 8)
    expect(shareMb({ heapGb: 8, cores: 8 }, cached)).toBeLessThan(shareMb(c, cached))
    const end = states(c, 0).at(-1) as MemoryState
    expect(end.evicted).toBeGreaterThan(0)
    expect(spilledMb(end)).toBeGreaterThan(spilledMb(states(c, -1).at(-1) as MemoryState))
    for (const line of code(c)) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('sorted runs merge to the sorted rows', () => {
    let s = spillMachine.initial
    for (let i = 0; i < 6; i++) s = spillMachine.step(s, 'go')?.state ?? s
    expect(s.runs).toHaveLength(2)
    expect(s.output).toEqual(ROWS.toSorted((a, b) => a - b))
    expect(spillMachine.step(s, 'go')).toBeNull()
  })

  test('layouts fit the machine; a cache pays from the second action on', () => {
    for (const l of Object.keys(LAYOUTS) as Layout[])
      expect(LAYOUTS[l].executors * containerGb(l)).toBeLessThanOrEqual(NODE_GB - OS_GB)
    expect(cacheMinutes(1).with).toBeGreaterThan(cacheMinutes(1).without)
    expect(cacheMinutes(2).with).toBeLessThan(cacheMinutes(2).without)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('spark-memory-spill visual', () => {
  test('a cache halves the share, tasks evict blocks and spill, and the job ends', async () => {
    const { container } = render(<SparkMemorySpill />)
    expect(readout('one task may hold')).toBe('1.2 GB')
    press('Cache customers, 3 GB')
    pick('It spills, and still finishes')
    press('Lock in', 'Forward', 'Forward')
    expect(place('Local disk').getAllByText(/runs? of/).length).toBeGreaterThan(0)
    expect(place('Local disk').getByText(/of customers/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    press('Forward', 'Forward', 'Forward')
    expect(screen.getByRole('status')).toHaveTextContent(/Spill \(Disk\)/)
  })

  test('16 GB with 2 cores: nothing spills', () => {
    render(<SparkMemorySpill />)
    pick('16 GB')
    pick('2')
    press('Skip', 'Forward', 'Forward', 'Forward', 'Forward')
    expect(readout('spilled so far, all tasks')).toBe('0 MB')
    expect(screen.getAllByText('done')).toHaveLength(2)
  })
})

describe('small views', () => {
  test('spark-heap-parts', async () => {
    const { container } = render(<SparkHeapParts />)
    expect(screen.getByText(/16 GB \+ 1.6 GB/)).toBeInTheDocument()
    pick('PySpark on Kubernetes')
    expect(screen.getByText(/16 GB \+ 6.4 GB/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-spill-runs', async () => {
    const { container } = render(<SparkSpillRuns />)
    press('Read rows', 'Spill to disk', 'Read rows', 'Spill to disk', 'Read rows', 'Merge')
    expect(
      place('Sorted output')
        .getAllByText(/^\d$/)
        .map((e) => e.textContent),
    ).toEqual(['1', '2', '3', '5', '6', '7', '8', '9'])
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-oom-kinds', async () => {
    const { container } = render(<SparkOomKinds />)
    pick('Container killed, over the limit')
    expect(place('Executor overhead').getByText('over the limit')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-cache-pays', async () => {
    const { container } = render(<SparkCachePays />)
    expect(screen.getByText('15 min')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } })
    expect(screen.getByText(/only gets slower/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-executor-layout', async () => {
    const { container } = render(<SparkExecutorLayout />)
    expect(readout('heap per core')).toBe('3.6 GB')
    pick('32 × 1 core')
    expect(readout('copies of a broadcast table')).toBe('32')
    expect(await seriousViolations(container)).toEqual([])
  })
})
