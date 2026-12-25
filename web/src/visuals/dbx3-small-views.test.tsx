import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button } from './dbx-test-kit'
import { GroupTags, NewFrame, SplitItem, TwoConditions } from './reshape-views'
import { JobRerun, MvRefresh, StreamAppend, ViewReads } from './gold-views'
import { run, stateOf } from './kit/sim'
import { jobTable, MV, STREAM } from './models/gold-views'
import { filtered, newColumns, perTag } from './models/reshape-views'
import { cast, silverRows, totals } from './models/silver-views'
import { NullRules, RebuildSilver, SilverVersions, TryCast } from './silver-views'

const VIEWS = {
  RebuildSilver,
  TryCast,
  NullRules,
  SilverVersions,
  NewFrame,
  SplitItem,
  TwoConditions,
  GroupTags,
  ViewReads,
  MvRefresh,
  StreamAppend,
  JobRerun,
}

describe('small views of bronze to silver, reshaping and gold objects', () => {
  test('models compute', () => {
    expect(silverRows(true)[0]?.city).toBe('hue')
    expect(cast('1,200', true)).toBe('NULL')
    expect(cast('18.75', false)).toBe('18.75')
    expect(totals('keep')).toEqual({ rows: 4, counted: 3, sum: 180, avg: 60 })
    expect(totals('zero').avg).toBe(45)
    expect(newColumns(true, true)).toEqual(['order_id', 'amount', 'fx_rate', 'amount_eur'])
    expect(filtered('&')).toHaveLength(1)
    expect(filtered('|')).toHaveLength(3)
    expect(perTag()).toContainEqual({ tag: 'web', count: 3 })
    expect(jobTable('INSERT INTO', 3)).toBe(9)
    const mv = stateOf(MV, run(MV, [{ type: 'order' }]))
    expect(mv).toEqual({ silver: 120, stored: 100 })
    const st = stateOf(STREAM, run(STREAM, [{ type: 'file' }, { type: 'refresh', full: false }]))
    expect(st).toMatchObject({ rows: 3, read: 1 })
    expect(MV.step(mv, { type: 'refresh' })?.note).toMatch(/up to date with silver: 120/)
  })

  test.each(Object.entries(VIEWS))('%s renders without serious axe issues', async (_, View) => {
    const { container } = render(<View />)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a refresh catches the materialized view up', async () => {
    const user = userEvent.setup()
    const view = render(<MvRefresh />)
    await user.click(button('A sale arrives'))
    await user.click(button('REFRESH'))
    expect(view.queryByText('behind')).not.toBeInTheDocument()
    view.unmount()
    const stream = render(<StreamAppend />)
    await user.click(button('A file lands'))
    await user.click(button('REFRESH'))
    expect(stream.getByText('last refresh read 1 file')).toBeInTheDocument()
  })
})
