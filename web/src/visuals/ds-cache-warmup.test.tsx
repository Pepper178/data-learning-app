import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsCacheWarmup, {
  DsCatalogPointer,
  DsHitRate,
  DsObjectRequests,
  DsScaleCompute,
  DsSharedNothing,
} from './ds-cache-warmup'
import { run, stateOf } from './kit/sim'
import { capacity, code, machine, type CacheEvent, type CacheGb } from './models/ds-cache-warmup'
import { hitRate, POINTER, scale, scan, type PointerEvent } from './models/ds-storage-views'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = CacheEvent | PredictEvent
const READ: Event = { type: 'read' }
const ADD: Event = { type: 'add' }
const ONE_RUN = Array<Event>(4).fill(READ)
const SKIP: Event = { type: 'predict', value: null }
const runs = (cacheGb: CacheGb, ...events: Event[]) => {
  const m = machine(cacheGb)
  return stateOf(m, run(m, events)).s.runs.map((r) => [r.hits, r.seconds])
}

describe('ds-cache-warmup model', () => {
  test('a scan bigger than the cache never hits; a bigger cache is warm at once', () => {
    expect(runs(6, ...ONE_RUN, ...ONE_RUN)).toEqual([
      [0, 24],
      [0, 24],
    ])
    expect(runs(24, ...ONE_RUN, ...ONE_RUN)[1]).toEqual([4, 6])
    expect(runs(0, ...ONE_RUN, ...ONE_RUN)[1]).toEqual([0, 24])
  })

  test('a second node makes each share fit', () => {
    expect(runs(6, ...ONE_RUN, ADD, READ, READ, READ, READ).at(-1)).toEqual([4, 3])
  })

  test('a restart keeps the cache, new machines start cold', () => {
    expect(runs(24, ...ONE_RUN, { type: 'restart' }, ...ONE_RUN)[1]).toEqual([4, 6])
    expect(runs(24, ...ONE_RUN, { type: 'replace' }, ...ONE_RUN)[1]).toEqual([0, 24])
  })

  test.each([0, 6, 24] as const)('holds in every reachable state: %i GB', (cacheGb) => {
    const m = machine(cacheGb)
    // Three nodes and three runs are enough to reach every kind of state.
    const short: typeof m = {
      ...m,
      step: (state, e) =>
        state.s.runs.length >= 3 || (e.type === 'add' && state.s.nodes.length >= 3)
          ? null
          : m.step(state, e),
    }
    const events: Event[] = [READ, ADD, { type: 'remove' }, { type: 'replace' }]
    for (const state of reachable(short, events, 60_000)) {
      for (const n of state.s.nodes) expect(n.cache.length).toBeLessThanOrEqual(capacity(cacheGb))
      const q = state.question
      if (q) expect(q.options).toContain(q.answer)
      if (q?.revealed) expect(q.answer).toBe(`${state.s.runs[1]?.hits} of 4`)
      toEnd(m, state, SKIP)
    }
    for (const line of code(cacheGb)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))

test('ds-cache-warmup: the guided run is cold twice, then a second node warms it', () => {
  render(<DsCacheWarmup />)
  for (let i = 0; i < 4; i++) click('Forward')
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  pick('2 of 4')
  click('Lock in')
  for (let i = 0; i < 4; i++) click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('You said: 2 of 4. Result: 0 of 4.')
  for (let i = 0; i < 9; i++) click('Forward')
  expect(screen.getByRole('region', { name: 'CN 2' })).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: '4 of 4' })).toBeInTheDocument()
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-shared-nothing', DsSharedNothing],
    ['ds-object-requests', DsObjectRequests],
    ['ds-catalog-pointer', DsCatalogPointer],
    ['ds-hit-rate', DsHitRate],
    ['ds-scale-compute', DsScaleCompute],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('only shared-nothing copies data to a new node', () => {
    render(<DsSharedNothing />)
    click('Add a node')
    expect(region('Node 3').getByText('copies 200 GB')).toBeInTheDocument()
    pick('Shared-data')
    click('Add a node')
    expect(region('Node 3').getByText('works at once')).toBeInTheDocument()
  })

  test('the numbers in the descriptions', () => {
    expect([scan(0.125).files, scan(128).files]).toEqual([32_768, 32])
    expect(Math.round(scan(0.125).waiting)).toBe(41)
    expect(hitRate(90)).toEqual({ cache: 9, remote: 4 })
    expect(scale(16)).toMatchObject({ idle: 4, seconds: scale(12).seconds })
  })

  test('nobody reads files that are not committed', () => {
    const events: PointerEvent[] = [{ type: 'write' }, { type: 'commit' }, { type: 'query' }]
    for (const s of reachable(POINTER, events)) {
      expect(s.read ?? 0).toBeLessThanOrEqual(s.current)
      expect(s.current).toBeLessThanOrEqual(s.written)
    }
  })
})

describe('ds-cache-warmup: who writes what', () => {
  test('Spark writes data files; Polaris writes the metadata file at the commit', () => {
    const [write, commit] = run(POINTER, [{ type: 'write' }, { type: 'commit' }] as PointerEvent[])
    expect(write?.note).not.toMatch(/metadata file v8/)
    expect(commit?.note).toMatch(/Polaris writes metadata file v8/)
    render(<DsCatalogPointer />)
    fireEvent.click(screen.getByRole('button', { name: 'Spark writes files' }))
    expect(screen.queryByText('metadata v8')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Spark commits' }))
    expect(screen.getByText('metadata v8')).toBeInTheDocument()
  })

  test('without a cache, a new node gets none', () => {
    const history = run(machine(0), [...ONE_RUN, ADD])
    expect(history.at(-1)?.note).not.toMatch(/cache starts empty/)
  })

  test('a partly warm run is not explained as if every file had been evicted', () => {
    const m = machine(6)
    // Two nodes share run 1, then one leaves: one file is still where run 2 looks for it.
    const { question } = stateOf(m, run(m, [ADD, READ, READ, { type: 'remove' }]))
    expect(question?.answer).toBe('1 of 4')
    expect(question?.why).not.toMatch(/evicts each one/)
  })
})
