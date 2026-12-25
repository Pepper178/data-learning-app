// A rolling update of a Deployment with 4 replicas: two ReplicaSets, their pods, and the
// Service that sends traffic to the ready ones. The arithmetic follows the Deployment
// controller in the source, pkg/controller/deployment/rolling.go and util/deployment_util.go:
// first scale the new ReplicaSet up to replicas + maxSurge pods in total, else scale the old
// one down while replicas - maxUnavailable stay available, unready old pods first. See also
// https://kubernetes.io/docs/concepts/workloads/controllers/deployment/ (rolling update,
// progressDeadlineSeconds = 600, no automatic rollback) and
// https://kubernetes.io/docs/concepts/services-networking/service/.
//
// Simplified on purpose:
// - The Deployment and ReplicaSet controllers act in one step, and so do all kubelets.
// - All new pods become ready in the same step; minReadySeconds is 0, so ready = available.
// - A pod leaves the endpoints when it is marked for deletion and is gone one step later.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const REPLICAS = 4
export type Version = 'v1' | 'v2'
export const other = (v: Version): Version => (v === 'v1' ? 'v2' : 'v1')

export interface Settings {
  surge: number
  unavailable: number
  /** v2 never passes its readiness probe. */
  bad: boolean
}

export interface Pod {
  id: number
  version: Version
  ready: boolean
  deleting: boolean
}

export interface State {
  settings: Settings
  /** The version in the Deployment's pod template. */
  template: Version
  pods: readonly Pod[]
  created: number
  /** The controller has reported ProgressDeadlineExceeded. */
  overdue: boolean
  rejected: boolean
  /** The learner has started a rollout before: Forward does not start another one. */
  began: boolean
  /** The fewest pods that will serve during the running rollout; fixed when it starts. */
  lowest: number
}

export type Event =
  | { type: 'apply' }
  | { type: 'undo' }
  | { type: 'scale-up' }
  | { type: 'scale-down' }
  | { type: 'stop' }
  | { type: 'probe' }
  | { type: 'deadline' }

export const podName = (p: Pod) =>
  `${p.version}-${'abcdefghijklmnopqrstuvwxyz'[p.id % 26]}${p.id < 26 ? '' : Math.floor(p.id / 26)}`
export const podIp = (p: Pod) => `10.244.${(p.id % 3) + 1}.${p.id + 10}`

/** The pods a ReplicaSet counts: those marked for deletion no longer belong to its number. */
export const counted = (s: State, v?: Version) =>
  s.pods.filter((p) => !p.deleting && (v === undefined || p.version === v))
export const endpoints = (s: State) => s.pods.filter((p) => p.ready && !p.deleting)
export const mostPods = ({ surge }: Settings) => REPLICAS + surge
export const leastReady = ({ unavailable }: Settings) => REPLICAS - unavailable

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const names = (pods: readonly Pod[]) => pods.map(podName).join(', ')

export function start(settings: Settings): State {
  return {
    settings,
    template: 'v1',
    pods: Array.from({ length: REPLICAS }, (_, id) => ({
      id,
      version: 'v1',
      ready: true,
      deleting: false,
    })),
    created: REPLICAS,
    overdue: false,
    rejected: false,
    began: false,
    lowest: REPLICAS,
  }
}

/** How many pods the new ReplicaSet may add now (NewRSNewReplicas). */
export function roomToAdd(s: State): number {
  const mine = counted(s, s.template).length
  return Math.max(0, Math.min(mostPods(s.settings) - counted(s).length, REPLICAS - mine))
}

/** The old pods the controller may remove now (reconcileOldReplicaSets). */
export function removable(s: State): Pod[] {
  const old = counted(s, other(s.template))
  const fresh = counted(s, s.template)
  const min = leastReady(s.settings)
  const budget = counted(s).length - min - fresh.filter((p) => !p.ready).length
  if (budget <= 0) return []
  const unready = old.filter((p) => !p.ready).slice(0, budget)
  const spare = Math.max(0, endpoints(s).length - min)
  return [...unready, ...old.filter((p) => p.ready).slice(0, spare)]
}

const canBeReady = (s: State, p: Pod) => p.version === 'v1' || !s.settings.bad
const complete = (s: State) =>
  s.pods.length === REPLICAS && s.pods.every((p) => p.version === s.template && p.ready)

function step(s: State, e: Event): Outcome<State> | null {
  const { settings } = s
  switch (e.type) {
    case 'apply':
      if (s.template === 'v2' || s.rejected) return null
      if (settings.surge === 0 && settings.unavailable === 0)
        return {
          state: { ...s, rejected: true },
          note: 'The API server rejects the change: maxUnavailable may not be 0 when maxSurge is 0. No pod could be added and none removed, so the rollout could never move.',
        }
      {
        const state: State = { ...s, template: 'v2', overdue: false, began: true }
        return {
          state: { ...state, lowest: lowest(state) },
          note: 'You change the image in the pod template to v2. The Deployment controller answers with a second ReplicaSet. The old one still has its pods.',
        }
      }
    case 'undo':
      if (s.template === 'v1') return null
      return {
        state: { ...s, template: 'v1', overdue: false },
        note: 'kubectl rollout undo writes the old template back. Now v1 is the wanted version and v2 the one to remove. The same rules apply in the other direction.',
      }
    case 'scale-up': {
      const n = roomToAdd(s)
      if (n === 0) return null
      const total = counted(s).length
      const added = Array.from({ length: n }, (_, i) => ({
        id: s.created + i,
        version: s.template,
        ready: false,
        deleting: false,
      }))
      return {
        state: { ...s, pods: [...s.pods, ...added], created: s.created + n },
        note: `The limit is ${mostPods(settings)} pods, and ${total} count now. The controller adds ${plural(n, 'pod')} of ${s.template}: ${names(added)}. Not ready yet, so no traffic.`,
      }
    }
    case 'scale-down': {
      const go = removable(s)
      if (go.length === 0) return null
      const serving = go.filter((p) => p.ready).length
      return {
        state: {
          ...s,
          pods: s.pods.map((p) => (go.includes(p) ? { ...p, ready: false, deleting: true } : p)),
        },
        note:
          serving === 0
            ? `${names(go)} never served traffic, so removing ${go.length === 1 ? 'it' : 'them'} costs nothing. Unready old pods always go first.`
            : `${endpoints(s).length} pods are ready and ${leastReady(settings)} must stay. The controller deletes ${plural(go.length, 'pod')}: ${names(go)}. The Service stops sending traffic there.`,
      }
    }
    case 'stop': {
      const gone = s.pods.filter((p) => p.deleting)
      if (gone.length === 0) return null
      const state = { ...s, pods: s.pods.filter((p) => !p.deleting) }
      return {
        state,
        note: `The kubelets stop ${names(gone)}: SIGTERM first, SIGKILL after 30 s by default.${done(state)}`,
      }
    }
    case 'probe': {
      const waiting = s.pods.filter((p) => !p.ready && !p.deleting && canBeReady(s, p))
      if (waiting.length === 0) return null
      const state = {
        ...s,
        pods: s.pods.map((p) => (waiting.includes(p) ? { ...p, ready: true } : p)),
      }
      return {
        state,
        note: `The readiness probe of ${names(waiting)} succeeds. ${waiting.length === 1 ? 'Its IP is' : 'Their IPs are'} added to the endpoints of the Service, and traffic arrives.${done(state)}`,
      }
    }
    case 'deadline':
      if (s.overdue || !stalled(s)) return null
      return {
        state: { ...s, overdue: true },
        note: `10 minutes without progress. The Deployment reports ProgressDeadlineExceeded, and does nothing more: Kubernetes does not roll back by itself. ${endpoints(s).length} of ${REPLICAS} pods still serve v1.`,
      }
  }
}

const done = (s: State) =>
  complete(s) ? ` The rollout is complete: all ${REPLICAS} pods run ${s.template}.` : ''

/** Nobody can act, and the wanted version is not up. */
export function stalled(s: State): boolean {
  return (
    !complete(s) &&
    roomToAdd(s) === 0 &&
    removable(s).length === 0 &&
    !s.pods.some((p) => p.deleting || (!p.ready && canBeReady(s, p)))
  )
}

function next(s: State): Event | null {
  if (s.rejected) return null
  if (roomToAdd(s) > 0) return { type: 'scale-up' }
  if (removable(s).length > 0) return { type: 'scale-down' }
  if (s.pods.some((p) => p.deleting)) return { type: 'stop' }
  if (s.pods.some((p) => !p.ready && canBeReady(s, p))) return { type: 'probe' }
  if (stalled(s) && !s.overdue) return { type: 'deadline' }
  return !s.began ? { type: 'apply' } : null
}

/** The fewest pods that serve from here to the end of the rollout. */
export function lowest(from: State): number {
  let s = from
  let least = endpoints(s).length
  for (let i = 0; i < 60; i++) {
    const e = next(s)
    const after = e && step(s, e)
    if (!after) return least
    s = after.state
    least = Math.min(least, endpoints(s).length)
  }
  return least
}

const base = (settings: Settings): Machine<State, Event> => ({
  initial: start(settings),
  intro:
    'Four pods run v1, and the Service sends traffic to all of them. Press Forward to change the image to v2, and watch the list of endpoints.',
  step,
  next,
})

export const DEFAULTS: Settings = { surge: 1, unavailable: 1, bad: false }

export const rollout = (settings: Settings): Machine<Asked<State>, Event | PredictEvent> =>
  predictOnce(base(settings), {
    place: 'cluster',
    ask: (s) =>
      s.template === 'v1'
        ? null
        : {
            text: 'what is the lowest number of pods that serve traffic during this rollout?',
            options: ['4', '3', '2'],
            answer: String(s.lowest),
            why: `At least replicas minus maxUnavailable stay ready: ${REPLICAS} − ${s.settings.unavailable} = ${leastReady(s.settings)}. maxSurge says how many extra pods may help.`,
          },
    // The first moment the lowest number is reached, or the end when it never drops.
    decides(e, s) {
      const after = step(s, e as Event)?.state
      if (!after) return false
      const serving = endpoints(after).length
      return (serving < REPLICAS && serving === s.lowest) || complete(after) || after.overdue
    },
  })

const GAP = '      '
/** The part of the manifest that decides the rollout. */
export const code = ({ settings, template }: State): string[] => [
  'kind: Deployment',
  'spec:',
  `  replicas: ${REPLICAS}`,
  '  strategy:',
  '    rollingUpdate:',
  `${GAP}maxSurge: ${settings.surge}`,
  `${GAP}maxUnavailable: ${settings.unavailable}`,
  '  template:',
  '    spec:',
  `${GAP}containers:`,
  `${GAP}- name: api`,
  `${GAP}  image: orders-api:${template}`,
]
export const IMAGE_LINE = 11
