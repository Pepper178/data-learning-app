import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import ManagedVsExternal, { ConvertDays, DroppedList, TableUpkeep } from './managed-vs-external'
import { code, MACHINE, readable, type TableEvent } from './models/managed-vs-external'

const EVENTS: TableEvent[] = [
  { type: 'set', kind: 'managed' },
  { type: 'set', kind: 'external' },
  { type: 'drop' },
  { type: 'undrop' },
  { type: 'wait' },
  { type: 'convert' },
  { type: 'rollback' },
  { type: 'erase' },
]
const after = (...events: TableEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const external: TableEvent = { type: 'set', kind: 'external' }
const drop: TableEvent = { type: 'drop' }
const wait: TableEvent = { type: 'wait' }

describe('managed-vs-external model', () => {
  test('after the recovery period only managed files are deleted', () => {
    expect(after(drop, wait, wait)).toMatchObject({ entry: 'gone', managed: 'deleted' })
    expect(after(external, drop, wait, wait)).toMatchObject({ entry: 'gone', bucket: 'files' })
  })

  test('UNDROP within the period brings the data back', () => {
    for (const first of [[], [external]])
      expect(readable(after(...first, drop, wait, { type: 'undrop' }))).toBe(true)
  })

  test('rollback works for 14 days only', () => {
    const convert: TableEvent = { type: 'convert' }
    const back: TableEvent = { type: 'rollback' }
    expect(after(external, convert, wait, wait, wait, back).kind).toBe('external')
    const late = after(external, convert, wait, wait, wait, wait)
    expect(late).toMatchObject({ kind: 'managed', bucket: 'deleted' })
    expect(readable(late)).toBe(true)
  })

  test('every state: a live managed table is readable, and Forward ends', () => {
    for (const state of reachable(MACHINE, [...EVENTS, { type: 'predict', value: null }])) {
      const { s } = state
      if (s.entry === 'live' && s.kind === 'managed') expect(readable(s)).toBe(true)
      toEnd(MACHINE, state, { type: 'predict', value: null })
      for (const line of code(s).lines) expect(line.length).toBeLessThanOrEqual(34)
      expect(code(s).current).toBeGreaterThanOrEqual(0)
    }
    expect(playThrough(MACHINE).asked).toBe(1)
  })
})

describe('managed-vs-external: what QA found', () => {
  test('a prediction made after DROP is answered on day 8', () => {
    const h = run(MACHINE, [
      { type: 'drop' },
      { type: 'predict', value: 'Deleted' },
      { type: 'wait' },
      { type: 'wait' },
    ])
    expect(stateOf(MACHINE, h).question).toMatchObject({ answer: 'Deleted', revealed: true })
  })
  test('no question about files that are already deleted, and the managed copy outlives a rollback', () => {
    const erased = run(MACHINE, [
      { type: 'set', kind: 'external' },
      { type: 'erase' },
      { type: 'drop' },
    ])
    expect(stateOf(MACHINE, erased).question).toBeNull()
    const back = run(MACHINE, [
      { type: 'set', kind: 'external' },
      { type: 'convert' },
      { type: 'rollback' },
    ])
    expect(stateOf(MACHINE, back).s).toMatchObject({ kind: 'external', managed: 'old copy' })
  })
})

describe('managed-vs-external visuals', () => {
  test('drop, predict, wait', async () => {
    const user = userEvent.setup()
    const { container } = render(<ManagedVsExternal />)
    await user.click(radio('External'))
    await user.click(button('DROP TABLE'))
    await user.click(radio('Still in storage'))
    await user.click(button('Lock in'))
    await user.click(button('Wait 4 days'))
    await user.click(button('Wait 4 days'))
    expect(place('Unity Catalog').getByText('no table orders')).toBeInTheDocument()
    expect(place('Your bucket s3://acme-raw').getByText('kept')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const upkeep = render(<TableUpkeep />)
    await user.click(button('Predictive optimization runs'))
    expect(place('Managed storage: clicks').getByText('compacted')).toBeInTheDocument()
    upkeep.unmount()
    const list = render(<DroppedList />)
    await user.click(button('DROP TABLE web_logs'))
    await user.click(button('SHOW TABLES DROPPED'))
    expect(list.getByText('EXTERNAL')).toBeInTheDocument()
    list.unmount()
    const days = render(<ConvertDays />)
    expect(days.getByText('kept for rollback')).toBeInTheDocument()
    expect(await seriousViolations(days.container)).toEqual([])
  })
})
