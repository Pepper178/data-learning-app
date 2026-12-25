import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowTaskLifecycle, {
  AirflowComponents,
  AirflowDagRuns,
  AirflowDbMemory,
  AirflowParseLoop,
  AirflowTaskStates,
} from './airflow-task-lifecycle'
import { seriousViolations } from '../test/axe'
import { run, stateOf } from './kit/sim'
import { parseCode } from './models/airflow-dag-basics'
import {
  CODE,
  finished,
  machine,
  MAX_TRIES,
  question,
  TASKS,
  type AirflowEvent,
  type AirflowState,
} from './models/airflow-task-lifecycle'

const EVENTS: AirflowEvent[] = [
  { type: 'schedule' },
  { type: 'queue' },
  { type: 'start' },
  { type: 'finish' },
  { type: 'timeout' },
  { type: 'upstreamFailed' },
  { type: 'taskError' },
  { type: 'killWorker' },
  { type: 'startWorker' },
  { type: 'killScheduler' },
  { type: 'startScheduler' },
  { type: 'guessScheduler', value: null },
  { type: 'guessWorker', value: null },
]

/** Every state the learner can reach, whatever they click. */
function reachable(): AirflowState[] {
  const seen = new Map([[JSON.stringify(machine.initial), machine.initial]])
  for (const s of seen.values())
    for (const e of EVENTS) {
      const out = machine.step(s, e)
      if (out) seen.set(JSON.stringify(out.state), out.state)
    }
  return [...seen.values()]
}

/** Forward until the end, skipping predictions. */
function toEnd(s: AirflowState): AirflowState {
  for (let i = 0; i < 60; i++) {
    const asked = question(s)
    const e: AirflowEvent | null = asked
      ? { type: asked === 'worker' ? 'guessWorker' : 'guessScheduler', value: null }
      : machine.next(s)
    if (!e) return s
    const out = machine.step(s, e)
    if (!out) throw new Error(`next gave an impossible event: ${e.type}`)
    s = out.state
  }
  throw new Error('never ends')
}

describe('model', () => {
  const states = reachable()

  test('queue, worker and rows agree in every reachable state', () => {
    expect(states.length).toBeGreaterThan(100)
    for (const s of states) {
      for (const t of TASKS) {
        const row = s.rows[t]
        expect(row.tries).toBeLessThanOrEqual(MAX_TRIES)
        expect(s.queue.includes(t)).toBe(row.state === 'queued')
        expect(s.worker.task === t).toBe(row.heartbeat === 'fresh')
        expect(row.state === 'running').toBe(row.heartbeat !== 'none')
      }
      if (s.worker.task) expect(s.worker.up).toBe(true)
      if (s.rows.report.tries > 0) expect(s.rows.load.state).toBe('success')
    }
  })

  test('Forward ends the run from every reachable state', () => {
    for (const s of states) expect(finished(toEnd(s))).toBe(true)
  })

  test('a dead scheduler changes no scheduling state', () => {
    for (const s of states.filter((x) => !x.scheduler))
      for (const type of ['schedule', 'queue', 'timeout', 'upstreamFailed'] as const)
        expect(machine.step(s, { type })).toBeNull()
  })

  test('code lines fit 34 columns', () => {
    for (const line of [...CODE, ...parseCode(true), ...parseCode(false)])
      expect(line.length).toBeLessThanOrEqual(34)
  })

  test('two dead workers use up both tries', () => {
    const s = stateOf(
      machine,
      run<AirflowState, AirflowEvent>(machine, [
        { type: 'schedule' },
        { type: 'queue' },
        { type: 'start' },
        { type: 'killWorker' },
        { type: 'timeout' },
        { type: 'startWorker' },
        { type: 'schedule' },
        { type: 'queue' },
        { type: 'start' },
        { type: 'killWorker' },
        { type: 'timeout' },
        { type: 'upstreamFailed' },
      ]),
    )
    expect(s.rows.load).toMatchObject({ state: 'failed', tries: 2 })
    expect(s.rows.report.state).toBe('upstream_failed')
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const place = (name: string) => within(screen.getByRole('region', { name }))
async function click(name: string, times = 1) {
  for (let i = 0; i < times; i++) await userEvent.click(button(name))
}

test('load finishes while the scheduler is dead, after the prediction', async () => {
  render(<AirflowTaskLifecycle />)
  await click('Forward', 3)
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(screen.getByRole('radio', { name: 'It is killed with the scheduler' }))
  await click('Lock in')
  await click('Forward')
  expect(place('Scheduler').getByText('killed')).toBeInTheDocument()
  await click('Forward')
  expect(screen.getByText(/You said: It is killed with the scheduler/)).toBeInTheDocument()
  expect(place('API server').getByText(/load: success/)).toBeInTheDocument()
  await click('Back')
  expect(place('Worker').getByText('load')).toBeInTheDocument()
})

test('a killed worker leaves the row running until the scheduler times it out', async () => {
  render(<AirflowTaskLifecycle />)
  await click('Forward', 3)
  await click('Kill worker')
  expect(
    place('Metadata database')
      .getByText(/no heartbeat/)
      .closest('[data-token]'),
  ).toHaveTextContent('running')
  expect(button('Start worker')).toHaveFocus()
  await click('Skip')
  await click('Forward')
  expect(place('Metadata database').getByText('up_for_retry')).toBeInTheDocument()
  await click('Reset')
  expect(screen.getByText('Step 0')).toBeInTheDocument()
})

describe('small views', () => {
  test('every run gets its own task instances', async () => {
    const { container } = render(<AirflowDagRuns />)
    await click('Next night')
    expect(button('Next night')).toHaveAttribute('aria-disabled', 'true')
    await click('Tasks finish')
    await click('Next night')
    const db = place('Task instances in the database')
    expect(db.getByText('3 × success')).toBeInTheDocument()
    expect(db.getByText('3 × none')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('load is handed from scheduler to queue to worker', async () => {
    render(<AirflowComponents />)
    expect(button('Worker starts it')).toHaveAttribute('aria-disabled', 'true')
    await click('Scheduler queues it')
    expect(place('Executor queue').getByText('run load')).toBeInTheDocument()
    await click('Worker starts it')
    await click('Worker ends it')
    expect(place('API server').getByText(/load: success/)).toBeInTheDocument()
  })

  test('a parse queries Postgres only while the query is top-level code', async () => {
    render(<AirflowParseLoop />)
    await click('30 seconds pass', 2)
    await click('Move query into task')
    await click('30 seconds pass', 2)
    expect(place('Postgres').getByText('got the query 2 ×')).toBeInTheDocument()
    await click('load runs')
    expect(place('Postgres').getByText('got the query 3 ×')).toBeInTheDocument()
  })

  test('a task that succeeded has no retry to wait for', async () => {
    render(<AirflowTaskStates />)
    await click('It succeeds')
    expect(screen.getByRole('button', { name: 'Retry delay ends' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
  })

  test('a second error uses up the retry', async () => {
    render(<AirflowTaskStates />)
    await click('It raises an error')
    await click('Retry delay ends')
    await click('Queue the retry')
    await click('Start the retry')
    await click('It raises an error')
    expect(place('Metadata database').getByText('failed')).toBeInTheDocument()
  })

  test('a new scheduler goes on from the rows', async () => {
    render(<AirflowDbMemory />)
    await click('Kill scheduler')
    await click('load ends')
    expect(button('Schedule report')).toHaveAttribute('aria-disabled', 'true')
    await click('Start scheduler')
    await click('Schedule report')
    expect(place('Metadata database').getByText('scheduled')).toBeInTheDocument()
  })
})
