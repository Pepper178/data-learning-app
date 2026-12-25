import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { AutoStop, BilledTime, NarrowDown, WhoCanAttach } from './dbx-picking-compute'
import { place, radio, readout } from './dbx-test-kit'
import { against, TYPES, type Need } from './models/dbx-compute-views'

const fits = (...needs: Need[]) =>
  TYPES.filter((t) => against(t, new Set(needs)) === undefined).map((t) => t.name)
const slide = (value: number) =>
  fireEvent.change(screen.getByRole('slider'), { target: { value: String(value) } })

describe('needs rule compute types out', () => {
  test('as the lesson says', () => {
    expect(fits()).toHaveLength(5)
    expect(fits('PySpark code', 'Ready in seconds')).toEqual(['Serverless notebooks and jobs'])
    expect(fits('RDD API', 'Ends with the run')).toEqual(['Classic jobs compute'])
    expect(fits('RDD API', 'Ready in seconds')).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('ticking needs names what is left', async () => {
    const user = userEvent.setup()
    const { container } = render(<NarrowDown />)
    await user.click(screen.getByRole('checkbox', { name: 'Machines in your network' }))
    expect(screen.getByText('Only one type is left: Classic jobs compute.')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the idle timeout is paid after the job', async () => {
    const { container } = render(<BilledTime />)
    slide(60)
    expect(screen.getByText('80 min')).toBeInTheDocument()
    expect(screen.getByText('20 min')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('auto stop trades minutes for starts', async () => {
    const user = userEvent.setup()
    const { container } = render(<AutoStop />)
    expect(readout('queries wait for a start')).toBe('4 of 5')
    slide(60)
    expect(readout('queries wait for a start')).toBe('2 of 5')
    await user.click(radio('Serverless'))
    expect(readout('for each start')).toBe('a few seconds')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('dedicated keeps others out', async () => {
    const user = userEvent.setup()
    const { container } = render(<WhoCanAttach />)
    await user.click(radio('Dedicated to Lan'))
    expect(place('Cannot use it').getAllByText('refused')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })
})
