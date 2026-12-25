// One run of the nightly orders DAG on CeleryExecutor: extract is done, then load, then report.
// Which process writes which task state, and what happens when the worker or the scheduler dies.
//
// Checked 2026-12-25 against the Airflow docs:
// - scheduling loop, scheduled -> queued under pool limits, then handed to the executor:
//   https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/scheduler.html
// - tasks report through the API server, not to the database:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/overview.html
// - task instance heartbeat timeout, fail or retry:
//   https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/tasks.html
// - defaults (task_instance_heartbeat_timeout 300 s, default_task_retry_delay 300 s):
//   https://airflow.apache.org/docs/apache-airflow/stable/configurations-ref.html
// Simplified: one worker with one slot, and only the messages that change a state are drawn.
import type { Machine, Outcome } from '../kit/sim'

export const TASKS = ['extract', 'load', 'report'] as const
export type Task = (typeof TASKS)[number]
export type TaskState =
  | 'none'
  | 'scheduled'
  | 'queued'
  | 'running'
  | 'success'
  | 'up_for_retry'
  | 'failed'
  | 'upstream_failed'

export interface Row {
  state: TaskState
  /** try_number; 0 until the task is first scheduled. */
  tries: number
  /** Heartbeats of a running task: arriving, or stopped because its process is gone. */
  heartbeat: 'none' | 'fresh' | 'stopped'
}

export interface AirflowState {
  scheduler: boolean
  worker: { up: boolean; task: Task | null }
  /** Messages in the executor's queue (Redis or RabbitMQ), next first. */
  queue: readonly Task[]
  rows: Readonly<Record<Task, Row>>
  /** Who acted in the last step, in words for the picture. */
  acting: { part: 'scheduler' | 'worker'; word: string } | null
  /** The last report the API server passed on to the database. */
  report: { count: number; text: string } | null
  /** The learner's two predictions: undefined not answered, null skipped. */
  guessScheduler?: string | null
  guessWorker?: string | null
  /** The scheduler has died at least once. */
  schedulerDied: boolean
  /** The worker has died while running a task at least once. */
  taskOrphaned: boolean
  /** The scheduler has ended a try because its heartbeats stopped. */
  timedOut: boolean
}

export type AirflowEvent =
  | { type: 'schedule' | 'queue' | 'start' | 'finish' | 'timeout' | 'upstreamFailed' }
  | { type: 'taskError' }
  | { type: 'killWorker' | 'startWorker' | 'killScheduler' | 'startScheduler' }
  | { type: 'guessScheduler' | 'guessWorker'; value: string | null }

export const MAX_TRIES = 2 // retries=1

export const SCHEDULER_OPTIONS = [
  'It finishes and is marked success',
  'It is killed with the scheduler',
  'It must run again from the start',
] as const
export const WORKER_OPTIONS = [
  'The scheduler, when heartbeats stay away',
  'The worker, with a last message',
  'The queue, by sending the task again',
] as const

const initial: AirflowState = {
  scheduler: true,
  worker: { up: true, task: null },
  queue: [],
  rows: {
    extract: { state: 'success', tries: 1, heartbeat: 'none' },
    load: { state: 'none', tries: 0, heartbeat: 'none' },
    report: { state: 'none', tries: 0, heartbeat: 'none' },
  },
  acting: null,
  report: null,
  schedulerDied: false,
  taskOrphaned: false,
  timedOut: false,
}

const UPSTREAM: Record<Task, Task | null> = { extract: null, load: 'extract', report: 'load' }

const find = (s: AirflowState, test: (row: Row, task: Task) => boolean): Task | null =>
  TASKS.find((t) => test(s.rows[t], t)) ?? null

const upstreamState = (s: AirflowState, t: Task): TaskState | null => {
  const up = UPSTREAM[t]
  return up && s.rows[up].state
}

/** A task whose row still says running although its process is gone. */
export const orphan = (s: AirflowState) => find(s, (r) => r.heartbeat === 'stopped')

const schedulable = (s: AirflowState) =>
  find(
    s,
    (r, t) =>
      r.state === 'up_for_retry' || (r.state === 'none' && upstreamState(s, t) === 'success'),
  )

const blocked = (s: AirflowState) =>
  find(
    s,
    (r, t) =>
      r.state === 'none' && ['failed', 'upstream_failed'].includes(upstreamState(s, t) ?? ''),
  )

/** The prediction the learner has to make (or skip) before the scene goes on by itself. */
export function question(s: AirflowState): 'scheduler' | 'worker' | null {
  if (s.taskOrphaned && s.guessWorker === undefined && !s.timedOut) return 'worker'
  const firstChance = s.worker.task === 'load' && s.scheduler && !s.schedulerDied
  return firstChance && s.guessScheduler === undefined ? 'scheduler' : null
}

export function finished(s: AirflowState): boolean {
  return TASKS.every((t) => ['success', 'failed', 'upstream_failed'].includes(s.rows[t].state))
}

function withRow(s: AirflowState, task: Task, row: Partial<Row>): AirflowState['rows'] {
  return { ...s.rows, [task]: { ...s.rows[task], ...row } }
}

const reported = (s: AirflowState, text: string) => ({
  report: { count: (s.report?.count ?? 0) + 1, text },
})

/** What a failed try becomes: another try, or the end. */
const afterFailure = (row: Row): TaskState => (row.tries < MAX_TRIES ? 'up_for_retry' : 'failed')

const explainFailure = (state: TaskState, task: Task) =>
  state === 'up_for_retry'
    ? `One retry is left, so ${task} waits as up_for_retry for retry_delay (5 minutes by default).`
    : `No retry is left, so ${task} is failed.`

function step(s: AirflowState, e: AirflowEvent): Outcome<AirflowState> | null {
  const { worker } = s
  switch (e.type) {
    case 'schedule': {
      const task = schedulable(s)
      if (!s.scheduler || !task) return null
      const tries = s.rows[task].tries + 1
      return {
        state: {
          ...s,
          rows: withRow(s, task, { state: 'scheduled', tries }),
          acting: { part: 'scheduler', word: `checks ${task}` },
        },
        note:
          tries > 1
            ? `retry_delay is over, so the scheduler sets ${task} to scheduled again, now as try ${tries}.`
            : `The scheduler loop reads the database: ${UPSTREAM[task]} is success, so ${task} may run. It sets the row to scheduled.`,
      }
    }
    case 'queue': {
      const task = find(s, (r) => r.state === 'scheduled')
      if (!s.scheduler || !task) return null
      return {
        state: {
          ...s,
          queue: [...s.queue, task],
          rows: withRow(s, task, { state: 'queued' }),
          acting: { part: 'scheduler', word: `queues ${task}` },
        },
        note: `The limits leave room, so the scheduler sets ${task} to queued and its executor puts a message in the queue. The scheduler does not run the task itself.`,
      }
    }
    case 'start': {
      const task = s.queue[0]
      if (!worker.up || worker.task || !task) return null
      return {
        state: {
          ...s,
          ...reported(s, `${task}: running`),
          queue: s.queue.slice(1),
          worker: { up: true, task },
          rows: withRow(s, task, { state: 'running', heartbeat: 'fresh' }),
          acting: { part: 'worker', word: `starts ${task}` },
        },
        note: `The worker takes the message and starts ${task}. The task tells the API server, which sets the row to running, and it keeps sending heartbeats.`,
      }
    }
    case 'finish': {
      const task = worker.task
      if (!task) return null
      return {
        state: {
          ...s,
          ...reported(s, `${task}: success`),
          worker: { up: true, task: null },
          rows: withRow(s, task, { state: 'success', heartbeat: 'none' }),
          acting: { part: 'worker', word: `ends ${task}` },
        },
        note: s.scheduler
          ? `${task} ends. The worker reports it to the API server, which sets the row to success.`
          : `${task} ends as success with no scheduler running: worker, API server and database were enough.${task === 'load' ? ' But nobody schedules report.' : ''}`,
      }
    }
    case 'taskError': {
      const task = worker.task
      if (!task) return null
      const state = afterFailure(s.rows[task])
      return {
        state: {
          ...s,
          ...reported(s, `${task}: ${state}`),
          worker: { up: true, task: null },
          rows: withRow(s, task, { state, heartbeat: 'none' }),
          acting: { part: 'worker', word: 'reports an error' },
        },
        note: `The code of ${task} raises an error. The worker is alive, so the failure is reported at once. ${explainFailure(state, task)}`,
      }
    }
    case 'timeout': {
      const task = orphan(s)
      if (!s.scheduler || !task) return null
      const state = afterFailure(s.rows[task])
      return {
        state: {
          ...s,
          rows: withRow(s, task, { state, heartbeat: 'none' }),
          acting: { part: 'scheduler', word: `gives up on ${task}` },
          timedOut: true,
        },
        note: `No heartbeat from ${task} for 300 seconds (the default), so the scheduler ends this try. ${explainFailure(state, task)}`,
      }
    }
    case 'upstreamFailed': {
      const task = blocked(s)
      if (!s.scheduler || !task) return null
      return {
        state: {
          ...s,
          rows: withRow(s, task, { state: 'upstream_failed' }),
          acting: { part: 'scheduler', word: `checks ${task}` },
        },
        note: `${task} needs its upstream to succeed (all_success), and that can no longer happen. The scheduler sets it to upstream_failed without running it.`,
      }
    }
    case 'killWorker': {
      if (!worker.up) return null
      const task = worker.task
      return {
        state: {
          ...s,
          worker: { up: false, task: null },
          rows: task ? withRow(s, task, { heartbeat: 'stopped' }) : s.rows,
          acting: null,
          taskOrphaned: s.taskOrphaned || task !== null,
        },
        note: task
          ? `The worker is killed, for example because memory ran out. ${task} died with it and could not report anything: its row still says running.`
          : 'The worker is killed while it had no task. No task instance is lost: messages wait in the queue until a worker is back.',
      }
    }
    case 'startWorker':
      if (worker.up) return null
      return {
        state: { ...s, worker: { up: true, task: null }, acting: null },
        note: orphan(s)
          ? 'A worker is back, but it knows nothing of the task that died. The row stays running until the scheduler notices.'
          : 'A worker is back and asks the queue for work.',
      }
    case 'killScheduler':
      if (!s.scheduler) return null
      return {
        state: { ...s, scheduler: false, acting: null, schedulerDied: true },
        note: worker.task
          ? `The scheduler is killed. The worker is a separate process, so ${worker.task} keeps running.`
          : 'The scheduler is killed. All states are safe in the database, but no task moves to scheduled or queued.',
      }
    case 'startScheduler':
      if (s.scheduler) return null
      return {
        state: { ...s, scheduler: true, acting: { part: 'scheduler', word: 'reads all rows' } },
        note: 'The scheduler is back. Its first loop reads the task instance rows and goes on from there: the database is its memory.',
      }
    case 'guessScheduler':
      if (question(s) !== 'scheduler') return null
      return {
        state: { ...s, guessScheduler: e.value, acting: null },
        note: 'Next, the scheduler is killed while load runs.',
      }
    case 'guessWorker':
      if (question(s) !== 'worker') return null
      return {
        state: { ...s, guessWorker: e.value, acting: null },
        note: 'The process is gone and its row says running. Time passes.',
      }
  }
}

function next(s: AirflowState): AirflowEvent | null {
  if (question(s)) return null
  // Show what the learner was asked about: a dead scheduler while load runs.
  if (s.worker.task === 'load' && s.guessScheduler !== undefined && !s.schedulerDied)
    return { type: 'killScheduler' }
  const work = ['finish', 'start', 'timeout', 'upstreamFailed', 'schedule', 'queue'] as const
  const repair = ['startScheduler', 'startWorker'] as const
  const type = [...work, ...(finished(s) ? [] : repair)].find((t) => step(s, { type: t }))
  return type ? { type } : null
}

export const machine: Machine<AirflowState, AirflowEvent> = {
  initial,
  intro:
    'The scheduler created tonight’s run of the orders DAG: one row per task in the database. extract is already success. Step forward, or kill a process at any moment.',
  step,
  next,
}

/** The DAG file, as a fragment. */
export const CODE = [
  'with DAG(',
  '    "orders_nightly",',
  '    default_args={"retries": 1},',
  '):',
  '    load = BashOperator(',
  '        task_id="load",',
  '        bash_command="make load",',
  '    )',
  '    extract >> load >> report',
] as const

/** The line of the DAG file the last event is about, if any. */
export function codeLine(s: AirflowState, e: AirflowEvent | null): number | undefined {
  switch (e?.type) {
    case undefined:
    case 'upstreamFailed':
      return 8
    case 'schedule':
      return TASKS.some((t) => s.rows[t].state === 'scheduled' && s.rows[t].tries > 1) ? 2 : 8
    case 'timeout':
    case 'taskError':
      return 2
    default:
      return s.worker.task === 'load' ? 6 : undefined
  }
}
