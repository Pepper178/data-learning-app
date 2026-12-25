// Broken pods, and what each kubectl command can and cannot show about them. The learner runs
// commands, reads the output and picks a fix. Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/,
// .../docs/concepts/workloads/pods/pod-lifecycle/ (CrashLoopBackOff, probes, container states),
// .../docs/concepts/containers/images/ (ImagePullBackOff),
// .../docs/concepts/configuration/manage-resources-containers/ (Pending, OOMKilled),
// .../docs/concepts/policy/resource-quotas/ (FailedCreate on the owner, no pod),
// and in the source pkg/scheduler/framework/types.go ("0/N nodes are available").
//
// All names and values are examples. The output is shortened to fit: fewer columns and fewer
// lines than kubectl prints, but the words are the ones kubectl uses.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type CaseId = 'pending' | 'image' | 'crash' | 'oom' | 'probe' | 'quota'
export const COMMANDS = ['get', 'describe', 'logs', 'previous', 'events'] as const
export type Command = (typeof COMMANDS)[number]

/** The way of a pod, in order. A pod is stuck at the first stage that failed. */
export const STAGES = ['created', 'scheduled', 'image pulled', 'app runs', 'ready'] as const
export type Stage = (typeof STAGES)[number]

export type Fix = 'request' | 'image' | 'setting' | 'limit' | 'probe' | 'quota' | 'delete'

export const FIX_LABEL: Record<Fix, string> = {
  request: 'Lower the memory request',
  image: 'Correct the image tag',
  setting: 'Add the missing setting',
  limit: 'Raise the memory limit',
  probe: 'Correct the probe path',
  quota: 'Raise the namespace quota',
  delete: 'Delete the pod',
}

interface Output {
  lines: readonly string[]
  /** How to read this output. It does not name the fix. */
  reading: string
  /** The last stage this output proves passed, and whether it shows where the pod is stuck. */
  passed?: Stage
  stuck?: true
}

export interface Case {
  /** What a colleague reports. */
  report: string
  pod: string
  stuckAt: Stage
  outputs: Record<Command, Output>
  fixes: readonly Fix[]
  fix: Fix
  /** Lines of the output that prove the cause. */
  proof: Command
  cause: string
}

/** Columns as kubectl prints them, with one space less when the row would get too wide. */
const table = (...rows: readonly (readonly string[])[]): string[] => {
  const widths = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((row) => row[i]?.length ?? 0)))
  const total = widths.reduce((a, b) => a + b, 0) + 2 * (widths.length - 1)
  const gap = total > 34 ? 1 : 2
  return rows.map((row) =>
    row
      .map((cell, i) => cell.padEnd((widths[i] ?? 0) + gap))
      .join('')
      .trimEnd(),
  )
}
const NO_POD = 'pods "month-end" not found'
const NO_PREVIOUS = (container: string, pod: string): Output => ({
  lines: ['previous terminated container', `"${container}" in pod "${pod}" not found`],
  reading: 'No container of this pod has ended before, so there is no earlier log to read.',
})

export const CASES: Record<CaseId, Case> = {
  pending: {
    report: 'The nightly model training has not started.',
    pod: 'train-0',
    stuckAt: 'scheduled',
    outputs: {
      get: {
        lines: table(['NAME', 'READY', 'STATUS', 'RESTARTS'], ['train-0', '0/1', 'Pending', '0']),
        reading:
          'Pending with no restarts: the pod exists, and nothing has run. Something before the start is in the way.',
        passed: 'created',
      },
      describe: {
        lines: [
          'Node:    <none>',
          'Requests:',
          '  memory: 64Gi',
          'Events:',
          '  Warning  FailedScheduling',
          '  0/3 nodes are available:',
          '  3 Insufficient memory.',
        ],
        reading:
          'Node is <none>, and the event comes from the scheduler. Compare the request with the size of your nodes, 32 GiB here.',
        stuck: true,
      },
      logs: {
        lines: [],
        reading: 'Nothing is printed. A pod without a node has no container, so it has no log.',
      },
      previous: {
        lines: [],
        reading: 'Nothing here either: no container of this pod has ever run.',
      },
      events: {
        lines: [
          'Warning  FailedScheduling',
          '  pod/train-0',
          '  0/3 nodes are available:',
          '  3 Insufficient memory.',
        ],
        reading: 'The same event as in describe, but among the events of the whole namespace.',
        stuck: true,
      },
    },
    fixes: ['limit', 'request', 'delete'],
    fix: 'request',
    proof: 'describe',
    cause: 'The pod asked for 64Gi, and every node has 32 GiB. With a request of 24Gi a node fits.',
  },
  image: {
    report: 'The new version of geo-api does not come up.',
    pod: 'geo-7d9',
    stuckAt: 'image pulled',
    outputs: {
      get: {
        lines: table(['NAME', 'READY', 'STATUS'], ['geo-7d9', '0/1', 'ImagePullBackOff']),
        reading: 'The node tried to pull the image, failed, and now waits before it tries again.',
        passed: 'scheduled',
      },
      describe: {
        lines: [
          'Node:   node-2',
          'Image:  registry.local/geo:2.1O',
          'Events:',
          '  Warning  Failed',
          '  Failed to pull image',
          '  "registry.local/geo:2.1O":',
          '  not found',
        ],
        reading:
          'The registry answered "not found", not "unauthorized". Read the image name letter by letter.',
        stuck: true,
      },
      logs: {
        lines: [
          'container "geo" in pod "geo-7d9"',
          'is waiting to start: trying and',
          'failing to pull image',
        ],
        reading:
          'There is no log, because no container has started yet. That already rules out the app.',
      },
      previous: NO_PREVIOUS('geo', 'geo-7d9'),
      events: {
        lines: [
          'Normal   Scheduled  pod/geo-7d9',
          'Warning  Failed     pod/geo-7d9',
          '  Failed to pull image: not found',
        ],
        reading: 'Scheduling worked; the pull did not. describe shows the full image name.',
        stuck: true,
      },
    },
    fixes: ['image', 'setting', 'delete'],
    fix: 'image',
    proof: 'describe',
    cause: 'The tag ends with the letter O instead of a zero: 2.1O. The tag 2.10 exists.',
  },
  crash: {
    report: 'The stock-sync pod restarts all the time.',
    pod: 'sync-x2',
    stuckAt: 'app runs',
    outputs: {
      get: {
        lines: table(['NAME', 'STATUS', 'RESTARTS'], ['sync-x2', 'CrashLoopBackOff', '7']),
        reading:
          'The container starts and ends, 7 times so far. The kubelet now waits longer before each new start.',
        passed: 'image pulled',
      },
      describe: {
        lines: [
          'Node:        node-1',
          'Last State:  Terminated',
          '  Reason:    Error',
          '  Exit Code: 1',
          '  Started:   09:14:02',
          '  Finished:  09:14:03',
        ],
        reading:
          'Exit code 1 means the app ended itself, after one second. Kubernetes does not know why; the app might have said so.',
        stuck: true,
      },
      logs: {
        lines: ['09:19:07 stock-sync 3.2 start'],
        reading:
          'The container has just been started again, and this is its new log. The error is in the log of the container that ended.',
      },
      previous: {
        lines: [
          '09:14:02 stock-sync 3.2 start',
          'Traceback (most recent call …):',
          '  File "/app/main.py", line 12',
          "KeyError: 'WAREHOUSE_URL'",
        ],
        reading:
          'The last words of the container that ended: the app read an environment variable that is not there.',
        stuck: true,
      },
      events: {
        lines: ['Warning  BackOff', '  pod/sync-x2', '  Back-off restarting failed', '  container'],
        reading: 'It confirms the restarts, and says nothing about the reason.',
      },
    },
    fixes: ['limit', 'delete', 'setting'],
    fix: 'setting',
    proof: 'previous',
    cause: 'Version 3.2 needs WAREHOUSE_URL, and the Deployment did not set it.',
  },
  oom: {
    report: 'The ingest-api drops requests a few times a day.',
    pod: 'ingest-5f',
    stuckAt: 'app runs',
    outputs: {
      get: {
        lines: table(['NAME', 'READY', 'STATUS', 'RESTARTS'], ['ingest-5f', '1/1', 'Running', '4']),
        reading:
          'Running and ready right now, so it looks healthy. The 4 restarts are the trace to follow.',
        passed: 'image pulled',
      },
      describe: {
        lines: [
          'Limits:',
          '  memory:    1Gi',
          'Last State:  Terminated',
          '  Reason:    OOMKilled',
          '  Exit Code: 137',
        ],
        reading:
          'The last container did not end by itself: 137 is 128 + 9, a SIGKILL, and the reason names who sent it.',
        stuck: true,
      },
      logs: {
        lines: ['11:02:44 batch 118 stored', '11:02:51 batch 119 stored'],
        reading:
          'The log of the running container, and all is well. The story is in the container before it.',
      },
      previous: {
        lines: ['10:57:20 batch 91 stored', '10:57:26 batch 92: 48,000 rows'],
        reading:
          'The log simply stops in the middle of a large batch, with no error. A killed process cannot write a last line.',
      },
      events: {
        lines: ['Normal   Pulled   pod/ingest-5f', 'Normal   Started  pod/ingest-5f'],
        reading: 'Only the restarts. The reason is stored in the pod status, not here.',
      },
    },
    fixes: ['probe', 'limit', 'setting'],
    fix: 'limit',
    proof: 'describe',
    cause: 'Large batches need more than the 1Gi limit, so the kernel kills the container.',
  },
  probe: {
    report: 'After the release, orders-api answers nobody.',
    pod: 'orders-c4',
    stuckAt: 'ready',
    outputs: {
      get: {
        lines: table(['NAME', 'READY', 'STATUS', 'RESTARTS'], ['orders-c4', '0/1', 'Running', '0']),
        reading:
          'Running, but 0 of 1 containers are ready, and nothing restarts. A Service sends no traffic to this pod.',
        passed: 'app runs',
      },
      describe: {
        lines: [
          'Readiness:  http-get',
          '  http://:8080/healthz',
          'Events:',
          '  Warning  Unhealthy',
          '  Readiness probe failed:',
          '  HTTP probe failed with',
          '  statuscode: 404',
        ],
        reading:
          'The app answers the probe, so it is alive. But it answers 404: it does not know this path.',
        stuck: true,
      },
      logs: {
        lines: ['serving on :8080', 'GET /healthz 404', 'GET /healthz 404'],
        reading: 'The app runs and logs each probe. Only the path is unknown to it.',
        stuck: true,
      },
      previous: NO_PREVIOUS('api', 'orders-c4'),
      events: {
        lines: ['Warning  Unhealthy', '  pod/orders-c4', '  Readiness probe failed: 404'],
        reading: 'The same event as in describe. It repeats at every probe.',
        stuck: true,
      },
    },
    fixes: ['delete', 'setting', 'probe'],
    fix: 'probe',
    proof: 'describe',
    cause: 'The release moved the health page to /ready, and the probe still asks for /healthz.',
  },
  quota: {
    report: 'The month-end Job is there, but no pod appears.',
    pod: 'month-end',
    stuckAt: 'created',
    outputs: {
      get: {
        lines: ['No resources found', 'in finance namespace.'],
        reading:
          'There is no pod to describe. Its controller could not create one, so ask for the events of the namespace.',
      },
      describe: {
        lines: ['Error from server (NotFound):', NO_POD],
        reading: 'You cannot describe a pod that does not exist.',
      },
      logs: {
        lines: ['Error from server (NotFound):', NO_POD],
        reading: 'No pod, so no container and no log.',
      },
      previous: {
        lines: ['Error from server (NotFound):', NO_POD],
        reading: 'No pod, so no container and no log.',
      },
      events: {
        lines: [
          'Warning  FailedCreate',
          '  job/month-end',
          '  pods is forbidden:',
          '  exceeded quota: finance,',
          '  requested: requests.cpu=8,',
          '  used: requests.cpu=6,',
          '  limited: requests.cpu=10',
        ],
        reading: 'The event belongs to the Job, not to a pod: the API server refused the new pod.',
        stuck: true,
      },
    },
    fixes: ['request', 'quota', 'delete'],
    fix: 'quota',
    proof: 'events',
    cause:
      'The namespace may request 10 CPU and already uses 6, so a pod that asks for 8 is refused.',
  },
}

export interface State {
  id: CaseId
  /** Commands run so far, oldest first. */
  ran: readonly Command[]
  /** What the terminal shows. */
  screen: { command: string; lines: readonly string[] } | null
  tried: readonly Fix[]
  solved: boolean
}

export type Event = { type: 'run'; command: Command } | { type: 'fix'; fix: Fix }

export function commandLine(command: Command, pod: string): string {
  switch (command) {
    case 'get':
      return 'kubectl get pods'
    case 'describe':
      return `kubectl describe pod ${pod}`
    case 'logs':
      return `kubectl logs ${pod}`
    case 'previous':
      return `kubectl logs ${pod} --previous`
    case 'events':
      return 'kubectl get events'
  }
}

export type Progress = 'unknown' | 'passed' | 'stuck' | 'not reached'

/** What the commands run so far prove about each stage. */
export function progress(s: State): Record<Stage, Progress> {
  const c = CASES[s.id]
  const outputs = s.ran.map((r) => c.outputs[r])
  const stuck = STAGES.indexOf(c.stuckAt)
  const foundStuck = s.solved || outputs.some((o) => o.stuck)
  const passed = Math.max(
    foundStuck ? stuck - 1 : -1,
    ...outputs.map((o) => (o.passed ? STAGES.indexOf(o.passed) : -1)),
  )
  const of = (i: number): Progress => {
    if (s.solved || i <= passed) return 'passed'
    if (!foundStuck) return 'unknown'
    return i === stuck ? 'stuck' : 'not reached'
  }
  return Object.fromEntries(STAGES.map((stage, i) => [stage, of(i)])) as Record<Stage, Progress>
}

/** True once an output that proves the cause has been read. */
export const hasProof = (s: State) => s.ran.includes(CASES[s.id].proof)

const WRONG: Record<Fix, string> = {
  request: 'You lower the memory request and create the pod again.',
  image: 'You change the image tag.',
  setting: 'You add an environment variable.',
  limit: 'You raise the memory limit.',
  probe: 'You change the probe path.',
  quota: 'You raise the quota.',
  delete: 'You delete the pod.',
}

function applyFix(s: State, fix: Fix): Outcome<State> | null {
  const c = CASES[s.id]
  if (s.solved || s.ran.length === 0 || !c.fixes.includes(fix) || s.tried.includes(fix)) return null
  if (fix === c.fix)
    return {
      state: {
        ...s,
        solved: true,
        tried: [...s.tried, fix],
        screen: {
          command: 'kubectl get pods',
          lines: ['READY  STATUS   RESTARTS', '1/1    Running  0'],
        },
      },
      note: `Solved. ${c.cause} The proof was in the output of ${commandLine(c.proof, c.pod)}.`,
    }
  const nothing =
    s.id === 'quota' ? 'There is still no pod.' : 'The pod ends up in the same state as before.'
  return {
    state: { ...s, tried: [...s.tried, fix] },
    note:
      fix === 'delete' && s.id === 'quota'
        ? `There is no pod to delete. ${hasProof(s) ? 'Read the event again: who refused what?' : 'Look for more evidence first.'}`
        : `${WRONG[fix]} ${nothing}${fix === 'delete' ? ' Its controller makes a new one from the same template, and the old logs are gone.' : ''} ${hasProof(s) ? 'The clue is already on your list: read it again.' : 'So far you have no proof of the cause: run another command.'}`,
  }
}

const base = (id: CaseId): Machine<State, Event> => ({
  initial: { id, ran: [], screen: null, tried: [], solved: false },
  intro: `Report: "${CASES[id].report}" Pick a command and read its output before you pick the next one. When you know the cause, choose a fix.`,
  step(s, e) {
    if (e.type === 'fix') return applyFix(s, e.fix)
    if (s.solved) return null
    const c = CASES[id]
    const { lines, reading } = c.outputs[e.command]
    return {
      state: {
        ...s,
        ran: s.ran.includes(e.command) ? s.ran : [...s.ran, e.command],
        screen: { command: commandLine(e.command, c.pod), lines },
      },
      note: reading,
    }
  },
  // The runbook's order, until the proof is on the screen. The fix is the learner's decision.
  next(s) {
    if (s.solved || hasProof(s)) return null
    const order: readonly Command[] =
      id === 'quota' ? ['get', 'events'] : ['get', 'describe', 'previous']
    const command = order.find((c) => !s.ran.includes(c))
    return command ? { type: 'run', command } : null
  },
})

const WHERE: Record<Stage, string> = {
  created: 'The pod was never created',
  scheduled: 'It has no node yet',
  'image pulled': 'It has a node, but no image',
  'app runs': 'The app starts, then ends',
  ready: 'The app runs, but is not ready',
}
const ASKED: readonly Stage[] = ['scheduled', 'image pulled', 'app runs', 'ready']

export type DebugMachine = Machine<Asked<State>, Event | PredictEvent>

const asking = (id: CaseId): DebugMachine =>
  predictOnce(base(id), {
    place: 'cluster',
    ask(s) {
      // The status is known and the reason is not: say which stage failed.
      const found = s.ran.some((c) => CASES[id].outputs[c].stuck)
      if (!s.ran.includes('get') || found || s.solved || id === 'quota') return null
      return {
        text: `the status of ${CASES[id].pod} is on the screen. Where is the pod stuck?`,
        options: ASKED.map((x) => WHERE[x]),
        answer: WHERE[CASES[id].stuckAt],
        why: 'The status already names the stage. describe and the logs then tell you why.',
      }
    },
    decides: (e) => e.type === 'run' && CASES[id].outputs[e.command].stuck === true,
  })

/** One machine per case: another case is another history. */
export const MACHINES: Record<CaseId, DebugMachine> = {
  crash: asking('crash'),
  pending: asking('pending'),
  image: asking('image'),
  oom: asking('oom'),
  probe: asking('probe'),
  quota: asking('quota'),
}
