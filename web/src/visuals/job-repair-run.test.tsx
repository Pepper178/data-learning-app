import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import JobRepairRun, { JobHealthMatrix, RunResultFromTasks, TaskWaitTime } from './job-repair-run'
import { MACHINE, repairSet, TASKS, unsuccessful, type RepairEvent } from './models/job-repair-run'

const EVENTS: RepairEvent[] = [
  { type: 'run' },
  { type: 'fix' },
  { type: 'repair' },
  { type: 'now' },
  ...(['load_fx', 'convert', 'report'] as const).map((broken) => ({
    type: 'set' as const,
    broken,
  })),
]

describe('job-repair-run model', () => {
  test('a repair never restarts a task that succeeded and is not downstream', () => {
    for (const { s } of reachable(
      {
        ...MACHINE,
        step: (state, e) =>
          state.s.runs > 2 || state.s.repairs > 2 ? null : MACHINE.step(state, e),
      },
      EVENTS,
    )) {
      const after = MACHINE.step({ s, question: null }, { type: 'repair' })?.state.s
      if (!after) continue
      for (const t of TASKS)
        if (!repairSet(s).includes(t)) expect(after.starts[t]).toBe(s.starts[t])
    }
  })

  test('a task can be opened before the run', () => {
    const opened = MACHINE.step(MACHINE.initial, { type: 'open', task: 'convert' })
    expect(opened?.note).toMatch('has not run yet')
    expect(opened && MACHINE.next(opened.state)).toEqual({ type: 'run' })
  })

  test('Forward traces to the broken task, fixes it and repairs', () => {
    for (const [broken, count] of [
      ['load_fx', 4],
      ['convert', 2],
      ['report', 1],
    ] as const) {
      const set = MACHINE.step(MACHINE.initial, { type: 'set', broken })?.state ?? MACHINE.initial
      const run = toEnd(MACHINE, set, { type: 'predict', value: null })
      expect(unsuccessful(run.s)).toEqual([])
      expect(run.s.repairs).toBe(1)
      const failed = MACHINE.step(set, { type: 'run' })?.state.s
      expect(failed && repairSet(failed)).toHaveLength(count)
    }
    expect(playThrough(MACHINE).asked).toBe(1)
  })
})

describe('job-repair-run visual and views', () => {
  test('repair without a fix fails again, then succeeds', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobRepairRun />)
    await user.click(button('Forward'))
    await user.click(screen.getAllByRole('radio', { name: 'report' })[1] as HTMLElement)
    await user.click(button('Repair run'))
    expect(screen.getAllByText(/nothing was fixed/)[0]).toBeInTheDocument()
    await user.click(button('Fix the cause'))
    await user.click(button('Repair run'))
    expect(readout('tasks a repair would run')).toBe('0')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <RunResultFromTasks />
        <TaskWaitTime />
        <JobHealthMatrix />
      </>,
    )
    await user.click(radio('publish'))
    expect(screen.getByText('Failed', { selector: 'strong' })).toBeInTheDocument()
    await user.click(radio('a retry'))
    expect(screen.getByText(/The error is in the first attempt/)).toBeInTheDocument()
    await user.click(radio('every other run'))
    expect(screen.getAllByText('skipped').length).toBe(9)
    expect(await seriousViolations(container)).toEqual([])
  })
})
