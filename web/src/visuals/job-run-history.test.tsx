import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import JobRunHistory, { MedianOrAverage, RunHourSlices, TaskAgainstNormal } from './job-run-history'
import { cause, DRILL, EVIDENCE, judge, RUNS, slowest, taskTimes } from './models/job-run-history'

describe('job-run-history drill', () => {
  test('the tasks add up to the run, and each history has its own cause', () => {
    for (const p of ['spike', 'trend', 'step'] as const) {
      expect(taskTimes(p).reduce((n, t) => n + t.latest, 0)).toBe(RUNS[p].at(-1))
      expect(slowest(p).task).toBe('transform')
      expect(taskTimes(p).reduce((n, t) => n + t.usual, 0)).toBe(judge(p).baseline)
    }
    expect(cause(EVIDENCE.spike)).toMatch('3.3 times')
    expect(cause(EVIDENCE.step)).toMatch('code change')
    expect(cause({ ...EVIDENCE.step, attempts: 2 })).toMatch('retry')
    expect(playThrough(DRILL).s.level).toBe(3)
  })

  test('from the run to the task to the cause', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobRunHistory />)
    await user.click(radio('the same input rows as usual'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    expect(screen.getByRole('status')).toHaveTextContent('more input rows than usual')
    await user.click(button('Forward'))
    expect(screen.getByText('3.3 times the usual input rows')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <RunHourSlices />
        <MedianOrAverage />
        <TaskAgainstNormal />
      </>,
    )
    const [length, odd] = screen.getAllByRole('slider') as [HTMLElement, HTMLElement]
    fireEvent.change(length, { target: { value: '40' } })
    expect(screen.getByText(/1 row for one run/)).toBeInTheDocument()
    // A run from 02:20 to 03:10 crosses a clock hour, so it has two rows.
    fireEvent.change(length, { target: { value: '50' } })
    expect(screen.getByText(/2 rows for one run/)).toBeInTheDocument()
    fireEvent.change(odd, { target: { value: '240' } })
    expect(readout('median')).toBe('30 min')
    expect(readout('average')).toBe('60 min')
    await user.click(radio('run B'))
    expect(screen.getByText(/extract itself took longer/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
