// Small views for the Learn steps of de9-airflow/07-concurrency-and-pools. Sources as in
// airflow-pool-slots.ts, and
// - executors: https://airflow.apache.org/docs/apache-airflow/stable/core-concepts/executor/index.html
// - weight rules:
//   https://airflow.apache.org/docs/apache-airflow/stable/administration-and-deployment/priority-weight.html
import type { Machine } from '../kit/sim'

/** Step 1. The start times are examples; a pod start depends on the cluster and the image. */
export const EXECUTORS = {
  LocalExecutor: {
    where: 'Machine of the scheduler',
    inside: 'process of load_prices',
    start: 1,
    note: 'The task is a process on the machine of the scheduler. It starts at once, but all tasks share this one machine.',
  },
  CeleryExecutor: {
    where: 'Celery worker 2',
    inside: 'process of load_prices',
    start: 1,
    note: 'A worker that is already running takes the task from the queue. It starts at once, with the image and memory that all tasks of the worker share.',
  },
  KubernetesExecutor: {
    where: 'New pod, only for this task',
    inside: 'container of load_prices',
    start: 15,
    note: 'Kubernetes first finds a node and starts a pod. The task may choose its own image and memory, and the pod is gone afterwards.',
  },
} as const
export type Executor = keyof typeof EXECUTORS
export const TASK_SECONDS = 10

/** Step 2: 24 tasks of one run are ready; the lowest limit decides. */
export const READY = 24
export interface GateState {
  parallelism: number
  maxActiveTasks: number
  pool: number
}
export type GateEvent = keyof GateState
const RAISED: GateState = { parallelism: 64, maxActiveTasks: 30, pool: 20 }
export const GATES: Record<GateEvent, string> = {
  parallelism: 'parallelism',
  maxActiveTasks: 'max_active_tasks',
  pool: 'pool reports',
}
export const running = (s: GateState) => Math.min(READY, ...Object.values(s))
export const full = (s: GateState) =>
  (Object.keys(GATES) as GateEvent[]).filter((k) => s[k] === running(s))

export const gateMachine: Machine<GateState, GateEvent> = {
  initial: { parallelism: 32, maxActiveTasks: 10, pool: 6 },
  intro: `One run has ${READY} tasks ready, but only 6 run. Raise a limit and see whether more tasks start.`,
  step: (s, e) => {
    if (s[e] === RAISED[e]) return null
    const state = { ...s, [e]: RAISED[e] }
    const before = running(s)
    const now = running(state)
    const by = GATES[full(state)[0] ?? 'pool']
    return {
      state,
      note:
        now === before
          ? `${GATES[e]} is now ${RAISED[e]}, but still only ${now} tasks run: ${by} is full.`
          : `${GATES[e]} was the full one. Now ${now} tasks run, and ${by} is the limit that is full.`,
    }
  },
  next: () => null,
}

/** Step 3: a pool of 3 slots, and a task that needs two of them. */
export const POOL = 3
export const CALLS = [
  { name: 'sync_prices', slots: 1 },
  { name: 'sync_stock', slots: 1 },
  { name: 'full_export', slots: 2 },
  { name: 'sync_orders', slots: 1 },
] as const
export interface PoolState {
  waiting: readonly number[]
  running: readonly number[]
}
export type PoolEvent = 'start' | 'end'
const slotsOf = (ids: readonly number[]) => ids.reduce((n, i) => n + (CALLS[i]?.slots ?? 0), 0)
export const used = (s: PoolState) => slotsOf(s.running)

export const poolMachine: Machine<PoolState, PoolEvent> = {
  initial: { waiting: [0, 1, 2, 3], running: [] },
  intro:
    'The pool partner_api has 3 slots. full_export is heavy and asks for 2 of them with pool_slots=2.',
  step: (s, e) => {
    if (e === 'end') {
      const [first, ...running] = s.running
      if (first === undefined) return null
      const n = slotsOf([first])
      return {
        state: { ...s, running },
        note: `${CALLS[first]?.name} ends and gives back ${n} ${n === 1 ? 'slot' : 'slots'}. ${POOL - slotsOf(running)} of ${POOL} are free now.`,
      }
    }
    const free = POOL - used(s)
    const pick = s.waiting.find((i) => slotsOf([i]) <= free)
    if (pick === undefined) return null
    const passed = s.waiting[0] !== pick ? CALLS[s.waiting[0] ?? 0]?.name : null
    const need = slotsOf([pick])
    return {
      state: { waiting: s.waiting.filter((i) => i !== pick), running: [...s.running, pick] },
      note: passed
        ? `${passed} needs 2 slots and only ${free} is free, so it waits. ${CALLS[pick]?.name} needs 1 and goes first.`
        : `${CALLS[pick]?.name} takes ${need} ${need === 1 ? 'slot' : 'slots'}.`,
    }
  },
  next: () => null,
}

/** Step 4: the total priority of each task of a chain, and of a task without a chain. */
export type Rule = 'downstream' | 'upstream' | 'absolute'
export const CHAIN = ['extract', 'clean', 'load', 'report'] as const

export function weights(rule: Rule, report: number) {
  const own = CHAIN.map((name) => (name === 'report' ? report : 1))
  const add = (from: readonly number[]) => from.reduce((n, w) => n + w, 0)
  return [
    ...CHAIN.map((name, i) => ({
      name: name as string,
      own: own[i] ?? 1,
      total:
        rule === 'absolute'
          ? (own[i] ?? 1)
          : add(rule === 'downstream' ? own.slice(i) : own.slice(0, i + 1)),
    })),
    { name: 'clean_logs', own: 1, total: 1 },
  ]
}
export const RULE_NOTE: Record<Rule, string> = {
  downstream:
    'downstream, the default: a task counts itself and everything after it. The start of a long chain goes first.',
  upstream:
    'upstream: a task counts itself and everything before it. Runs that are almost done go first.',
  absolute: 'absolute: only the priority_weight you wrote counts.',
}
