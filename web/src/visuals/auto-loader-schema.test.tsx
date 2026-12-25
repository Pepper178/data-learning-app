import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import AutoLoaderSchema, {
  FileDetection,
  InferredTypes,
  LoadOnce,
  PlannedStop,
} from './auto-loader-schema'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, send, stateOf } from './kit/sim'
import {
  code,
  lostCoupon,
  MACHINES,
  rescued,
  schemaOf,
  type LoaderEvent,
  type Mode,
} from './models/auto-loader-schema'

const MODES = Object.keys(MACHINES) as Mode[]
const after = (mode: Mode, ...events: LoaderEvent[]) =>
  stateOf(MACHINES[mode], run(MACHINES[mode], events)).s
const land: LoaderEvent = { type: 'land' }
const go: LoaderEvent = { type: 'run' }
const merge: LoaderEvent = { type: 'merge' }
const EVENTS: readonly LoaderEvent[] = [land, go, merge, { type: 'schema' }, { type: 'remove' }]

describe('auto-loader-schema model', () => {
  test('addNewColumns saves the schema before it stops, and the restart loads the file', () => {
    const stopped = after('addNewColumns', land, go, land, go)
    expect(stopped).toMatchObject({ stopped: 'saved', loaded: ['1.json'] })
    expect(schemaOf(stopped)).toContain('coupon')
    const ready = after('addNewColumns', land, go, land, go, go)
    expect(ready.loaded).toEqual(['1.json', '2.json'])
    expect(ready.columns).toEqual(['order_id', 'amount', 'coupon', '_rescued_data'])
  })

  test('without mergeSchema the table refuses the new column on every restart', () => {
    const s = after('addNewColumns', land, go, merge, land, go, go, go)
    expect(s).toMatchObject({ stopped: 'table', loaded: ['1.json'] })
    expect(after('addNewColumns', land, go, merge, land, go, go, merge, go).stopped).toBeNull()
  })

  test('rescue keeps the value and the path; none loses it', () => {
    const s = after('rescue', land, go, land, go)
    expect(s.schemas).toHaveLength(1)
    const row = s.rows[1]
    expect(row && rescued(s, row)).toBe('{"coupon":"TET","_file_path":".../2.json"}')
    expect(lostCoupon(after('none', land, go, land, go))).toBe(1)
  })

  test('failOnNewColumns stays stopped until a person acts', () => {
    const stuck = [land, go, land, go, go] as const
    expect(after('failOnNewColumns', ...stuck)).toMatchObject({ stopped: 'refused', failures: 2 })
    expect(after('failOnNewColumns', ...stuck, { type: 'schema' }, go).rows).toHaveLength(2)
    expect(after('failOnNewColumns', ...stuck, { type: 'remove' }, go).rows).toHaveLength(1)
  })

  test('the notes and the question name the files that bring coupon', () => {
    const note = (...events: LoaderEvent[]) => run(MACHINES.failOnNewColumns, events).at(-1)?.note
    expect(note(land, land, go)).toMatch(/^2\.json has a new column/)
    expect(note(land, land, land, go)).toMatch(/^2\.json and 3\.json have a new column/)
    // The second file with coupon is a new stop, not a restart on the file that was removed.
    expect(note(land, go, land, go, { type: 'remove' }, land, go)).toMatch(/^3\.json has/)
    const saved = run(MACHINES.addNewColumns, [land, land, go]).at(-1)?.note
    expect(saved).toMatch(/^2\.json has a column/)
    const removed: LoaderEvent[] = [land, land, go, { type: 'remove' }, go, land]
    const { question } = stateOf(MACHINES.failOnNewColumns, run(MACHINES.failOnNewColumns, removed))
    expect(question?.text).toMatch(/3\.json/)
  })

  test.each(MODES)('%s: each file is loaded at most once, and only none loses a value', (mode) => {
    const seen = new Set<string>()
    const visit = (events: LoaderEvent[]) => {
      const history = run(MACHINES[mode], events)
      const { s } = stateOf(MACHINES[mode], history)
      const key = JSON.stringify(s)
      if (seen.has(key)) return
      seen.add(key)
      expect(new Set(s.rows.map((r) => r.name)).size).toBe(s.rows.length)
      expect(s.rows.map((r) => r.name)).toEqual(s.loaded)
      if (mode !== 'none') expect(lostCoupon(s)).toBe(0)
      playThrough(MACHINES[mode], history)
      for (const line of code(s)) expect(line.length).toBeLessThanOrEqual(34)
      if (events.length < 7)
        for (const e of EVENTS)
          if (send(MACHINES[mode], history, e) !== history) visit([...events, e])
    }
    visit([])
    expect(seen.size).toBeGreaterThan(10)
    const { asked, s } = playThrough(MACHINES[mode])
    expect(asked).toBe(1)
    expect(s.rows).toHaveLength(mode === 'failOnNewColumns' ? 1 : 3)
  })
})

describe('auto-loader-schema visual', () => {
  test('stop, restart, and a new mode starts over', async () => {
    const user = userEvent.setup()
    const { container } = render(<AutoLoaderSchema />)
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    await user.click(radio('It stops and saves coupon'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('You predicted it')
    expect(place('Schema location, _schemas').getByText(/version 1:.*coupon/)).toBeInTheDocument()
    await user.click(button('Restart the stream'))
    expect(place('Table bronze.orders').getByText(/coupon NULL/)).toBeInTheDocument()
    expect(readout('orders in bronze')).toBe('2')
    await user.click(radio('none (schema given)'))
    expect(readout('orders in bronze')).toBe('0')
    expect(place('Schema in your code').getByText(/version 0/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('a run that dies marks nothing', async () => {
    const user = userEvent.setup()
    const { container } = render(<LoadOnce />)
    await user.click(button('Run dies halfway'))
    expect(screen.getByText('orders from 0 files')).toBeInTheDocument()
    await user.click(button('Run (availableNow)'))
    await user.click(button('Run (availableNow)'))
    expect(screen.getByText('orders from 3 files')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('events do not depend on the old files', async () => {
    const user = userEvent.setup()
    const { container } = render(<FileDetection />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5000' } })
    expect(screen.getByText(/looks at 5,020 names/)).toBeInTheDocument()
    await user.click(radio('file events'))
    expect(screen.getByText(/looks at 20 events/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a string column takes a word, a number column rescues it', async () => {
    const user = userEvent.setup()
    const { container } = render(<InferredTypes />)
    await user.click(button('qty arrives as a word'))
    expect(screen.getByRole('cell', { name: 'two' })).toBeInTheDocument()
    await user.click(radio('inferColumnTypes'))
    expect(screen.getByRole('cell', { name: '{"qty": "two", ...}' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('retries bring the data seven hours earlier', async () => {
    const user = userEvent.setup()
    const { container } = render(<PlannedStop />)
    expect(screen.getByText('09:10')).toBeInTheDocument()
    await user.click(radio('2'))
    expect(screen.getByText('02:05')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
