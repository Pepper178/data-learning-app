// Small views for "Debugging pods that will not run". Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/reference/command-line-tools-reference/kube-apiserver/
// (--event-ttl, 1 h by default), pkg/kubelet/kubelet_pods.go (which container `logs` reads),
// https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/ (first restart at once,
// then delays of 10 s, doubled up to 300 s; after 10 minutes without a problem a crash counts as
// the first again; doBackOff in pkg/kubelet/kuberuntime/kuberuntime_manager.go), .../pods/pod-termination/,
// https://kubernetes.io/docs/reference/access-authn-authz/rbac/.
// Names, times and counts are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. What each command reads ----------

export type Reader = 'get' | 'describe' | 'logs'
export type Source = 'status' | 'last-state' | 'events' | 'old-log' | 'new-log'
export const READS: Record<Reader, readonly Source[]> = {
  get: ['status'],
  describe: ['status', 'last-state', 'events'],
  logs: ['new-log'],
}
export interface ReadState {
  last: Reader | null
}
export interface ReadEvent {
  type: 'read'
  with: Reader
}
const READ_NOTE: Record<Reader, string> = {
  get: 'get pods prints one line per pod from the stored status. It is quick and says how far each pod got.',
  describe:
    'describe adds the last ended container, with its exit code, and the events about this pod. Events are deleted after 1 hour by default, so look early.',
  logs: 'logs goes through the API server to the kubelet, which reads a file on the node: by default the file of the newest container. The older file is still there, but this command did not open it.',
}
export const READ: Machine<ReadState, ReadEvent> = {
  initial: { last: null },
  intro:
    'The container of this pod has restarted once. What you can learn about it is stored in different places. Which command reads which?',
  step: (_, e) => ({ state: { last: e.with }, note: READ_NOTE[e.with] }),
  next: () => ({ type: 'read', with: 'get' }),
}

// ---------- 2. CrashLoopBackOff is a growing wait ----------

export const MAX_WAIT_S = 300
/** Seconds the kubelet waits before restart number n, from 1. */
export const waitBefore = (n: number) => (n === 1 ? 0 : Math.min(MAX_WAIT_S, 10 * 2 ** (n - 2)))
export interface CrashState {
  waits: readonly number[]
}
export interface CrashEvent {
  type: 'crash' | 'healthy'
}
export const CRASH: Machine<CrashState, CrashEvent> = {
  initial: { waits: [] },
  intro:
    'A container runs, and its app will end with an error soon after every start. Let it crash and watch the wait before the next start.',
  step({ waits }, e) {
    if (e.type === 'healthy')
      return waits.length === 0
        ? null
        : {
            state: { waits: [] },
            note: 'The container now runs for 10 minutes without a problem. The kubelet forgets the earlier waits: the next crash counts as the first one, and its restart comes at once.',
          }
    if (waits.length === 7) return null
    const wait = waitBefore(waits.length + 1)
    return {
      state: { waits: [...waits, wait] },
      note:
        wait === 0
          ? 'The app ended, and restart 1 comes at once. From the next crash on, the kubelet waits before it starts the container.'
          : wait === MAX_WAIT_S
            ? `Restart ${waits.length + 1} waits ${MAX_WAIT_S} s, and it will not get longer. After a fix, delete the pod or roll out the new template instead of waiting for the next try.`
            : `The app ended, and restart ${waits.length + 1} waits ${wait} s. During that wait kubectl shows CrashLoopBackOff. Each further wait doubles.`,
    }
  },
  next: () => ({ type: 'crash' }),
}

// ---------- 3. Exit codes ----------

export type Ending = 'done' | 'error' | 'oom' | 'term'
export const ENDINGS: Record<
  Ending,
  { label: string; who: string; what: string; code: number; reason: string; sum: string }
> = {
  done: {
    label: 'Work is finished',
    who: 'the app',
    what: 'returns from main',
    code: 0,
    reason: 'Completed',
    sum: 'The app chose 0. For a Job that is success. For a server it is a surprise: why did it stop?',
  },
  error: {
    label: 'Bad SQL in the app',
    who: 'the app',
    what: 'ends with an exception',
    code: 1,
    reason: 'Error',
    sum: 'The app chose this number, and only its log can explain it.',
  },
  oom: {
    label: 'Over the memory limit',
    who: 'the kernel',
    what: 'sends SIGKILL (9)',
    code: 137,
    reason: 'OOMKilled',
    sum: '128 + 9 = 137. A process cannot catch SIGKILL, so its log just stops.',
  },
  term: {
    label: 'Node is drained',
    who: 'the kubelet',
    what: 'sends SIGTERM (15)',
    code: 143,
    reason: 'Error',
    sum: '128 + 15 = 143. The process ended on the polite signal, inside its grace period. An app that catches SIGTERM and exits by itself shows 0 instead.',
  },
}

// ---------- 4. RBAC: a role does nothing until it is bound ----------

export interface RbacState {
  role: boolean
  binding: boolean
  asked: Verb | null
}
export type Verb = 'list' | 'delete'
export type RbacEvent = { type: 'role' } | { type: 'bind' } | { type: 'ask'; verb: Verb }
export const allows = (s: RbacState, verb: Verb) => s.role && s.binding && verb === 'list'
export const ACCOUNT = 'dq-checker'

export const RBAC: Machine<RbacState, RbacEvent> = {
  initial: { role: false, binding: false, asked: null },
  intro: `The pod runs as service account ${ACCOUNT}. Its app wants to list ConfigMaps in namespace quality. Ask the API server, then build the permission.`,
  step(s, e) {
    switch (e.type) {
      case 'role':
        return s.role
          ? null
          : {
              state: { ...s, role: true, asked: null },
              note: 'The Role lists what is allowed: get and list on configmaps. It names no user, so nobody has it yet.',
            }
      case 'bind':
        return s.binding || !s.role
          ? null
          : {
              state: { ...s, binding: true, asked: null },
              note: `The RoleBinding connects the Role to service account ${ACCOUNT}. The pod needs no restart: the API server checks every request anew.`,
            }
      case 'ask': {
        const yes = allows(s, e.verb)
        const why = yes
          ? 'The account is bound to a Role that contains this verb.'
          : !s.role
            ? 'No rule allows it, and what is not allowed is forbidden.'
            : !s.binding
              ? 'A Role exists, but no RoleBinding gives it to this account.'
              : 'The Role has get and list, not delete. That is the point: grant only what the app needs.'
        return {
          state: { ...s, asked: e.verb },
          note: `Can ${ACCOUNT} ${e.verb} configmaps? ${yes ? 'Yes' : 'No'}. ${why}`,
        }
      }
    }
  },
  next: () => ({ type: 'role' }),
}
