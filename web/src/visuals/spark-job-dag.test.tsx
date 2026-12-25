import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { send, stateOf, type History } from './kit/sim'
import {
  COUNTER_CODE,
  jobDone,
  jobMachine,
  LAUNCH_LOSS,
  prediction,
  program,
  QUERIES,
  tasksRun,
  type JobEvent,
  type JobState,
} from './models/spark-job-dag'
import SparkJobDag, {
  SparkCodePlace,
  SparkJobStages,
  SparkLazyPlan,
  SparkRoles,
  SparkTaskRetry,
} from './spark-job-dag'

const SKIP: JobEvent = { type: 'predict', value: null }

function finish(persist: boolean, h: History<JobState, JobEvent> = []) {
  const m = jobMachine(persist)
  for (;;) {
    const s = stateOf(m, h)
    const longer = send(m, h, m.next(s) ?? SKIP)
    if (longer === h) return h
    h = longer
  }
}

describe('spark-job-dag model', () => {
  test('two actions run 6 + 6 tasks, or 6 + 2 with persist', () => {
    const count = (persist: boolean) => finish(persist).at(-1)?.state
    expect(tasksRun(count(false) as JobState)).toBe(12)
    expect(tasksRun(count(true) as JobState)).toBe(8)
    for (const p of [true, false]) expect(prediction(p).options).toContain(prediction(p).answer)
  })

  test('no task exists before the first action', () => {
    for (const persist of [true, false]) {
      const lines = program(persist)
      for (const { state } of finish(persist))
        if (!lines.slice(0, state.line).some((l) => l.action)) expect(state.job).toBeNull()
    }
  })

  test('losing an executor at any moment: the program still ends, with more tasks at most', () => {
    for (const persist of [true, false]) {
      const m = jobMachine(persist)
      const h = finish(persist)
      let lost = 0
      for (let i = 0; i <= h.length; i++) {
        const past = h.slice(0, i)
        const after = send(m, past, LAUNCH_LOSS)
        if (after === past) continue
        lost++
        const end = stateOf(m, finish(persist, after))
        expect(jobDone(end) && end.jobs === 2).toBe(true)
        expect(tasksRun(end)).toBeGreaterThanOrEqual(persist ? 8 : 12)
      }
      expect(lost).toBeGreaterThan(3)
    }
  })

  test('the code is valid Python: a line starts with a dot or a space only inside brackets', () => {
    for (const persist of [true, false]) {
      let open = 0
      for (const line of program(persist).flatMap((l) => l.code)) {
        expect(line.length).toBeLessThanOrEqual(34)
        if (open === 0) expect(line).toMatch(/^[^\s.]/)
        open += (line.match(/\(/g) ?? []).length - (line.match(/\)/g) ?? []).length
      }
      expect(open).toBe(0)
    }
    for (const line of Object.values(COUNTER_CODE).flat())
      expect(line.length).toBeLessThanOrEqual(34)
  })

  test('one stage more than shuffles, 2 TB is 16,384 scan tasks', () => {
    expect(QUERIES.filter.stages).toHaveLength(1)
    expect(QUERIES.group.stages.map((s) => s.tasks)).toEqual([16_384, 200])
    expect(QUERIES.join.stages).toHaveLength(4)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const forward = (n: number) => {
  for (let i = 0; i < n; i++) press('Forward')
}
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('spark-job-dag visual', () => {
  test('nothing runs until the action; the second action runs it all again', async () => {
    const { container } = render(<SparkJobDag />)
    forward(3)
    expect(readout('tasks started so far')).toBe('0')
    expect(place('Stages of the job').getByText(/no job/)).toBeInTheDocument()
    forward(2)
    expect(screen.getAllByText('runs')).toHaveLength(5)
    expect(await seriousViolations(container)).toEqual([])
    forward(4)
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    pick('All 6 again')
    press('Lock in')
    forward(6)
    expect(readout('tasks started so far')).toBe('12')
    expect(screen.getByRole('status')).toHaveTextContent(/persist what both actions need/)
  })

  test('with persist the second action runs 2 tasks and has no shuffle files', () => {
    render(<SparkJobDag />)
    pick('With totals.persist()')
    forward(10)
    press('Skip')
    forward(1)
    expect(screen.queryByRole('region', { name: 'Local disk 1' })).toBeNull()
    forward(2)
    expect(readout('tasks started so far')).toBe('8')
  })

  test('losing executor 2 after the map stage repeats its map tasks', () => {
    render(<SparkJobDag />)
    forward(6)
    press('Lose executor 2')
    expect(place('Tasks that wait').getByText('map 1')).toBeInTheDocument()
    expect(place('Tasks that wait').queryByText('map 0')).toBeNull()
  })
})

describe('small views', () => {
  test('spark-roles', async () => {
    const { container } = render(<SparkRoles />)
    press('payments.count()')
    expect(screen.queryByText('out of memory')).toBeNull()
    press('Back', 'payments.toPandas()')
    expect(screen.getByText('out of memory')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-lazy-plan', async () => {
    const { container } = render(<SparkLazyPlan />)
    press('cast amount')
    expect(screen.getByText('idle: no row was read')).toBeInTheDocument()
    press('show()')
    expect(screen.getByText('task failed')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-job-stages', async () => {
    const { container } = render(<SparkJobStages />)
    pick('join, groupBy, write')
    expect(screen.getByText('Stage 4')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-task-retry', async () => {
    const { container } = render(<SparkTaskRetry />)
    press('The attempt fails', 'The attempt succeeds')
    expect(screen.getByText('Tasks: 48/48 (1 failed)')).toBeInTheDocument()
    press('Reset')
    for (let i = 0; i < 4; i++) press('The attempt fails')
    expect(screen.getByText('job aborted')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-code-place', async () => {
    const { container } = render(<SparkCodePlace />)
    expect(screen.getByText(/print shows 0/)).toBeInTheDocument()
    pick('Accumulator')
    expect(screen.getByText(/print shows 6/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
