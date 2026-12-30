// Volumes, autoscaling and admission. Facts (Kubernetes 1.37 documentation):
// https://kubernetes.io/docs/concepts/storage/persistent-volumes/ (binding, Released, protection)
// https://kubernetes.io/docs/concepts/storage/storage-classes/#volume-binding-mode
// https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/
//   (formula, 10 % tolerance, 15 s, 300 s window, at most +100 % or +4 pods per 15 s)
// https://kubernetes.io/docs/concepts/policy/limit-range/ and /resource-quotas/
// Names, sizes and loads are example values.
import type { Machine } from '../kit/sim'
import { predictOnce } from './predict-once'

// ---------- The life of a volume ----------

export type Mode = 'Immediate' | 'WaitForFirstConsumer'
export type Policy = 'Delete' | 'Retain'
export interface Volume {
  id: number
  data: boolean
  state: 'Bound' | 'Released' | 'Available'
}
export interface VolumeState {
  claim: { state: 'Pending' | 'Bound' | 'Terminating'; volume: number | null } | null
  pod: boolean
  volumes: readonly Volume[]
  made: number
}
export type VolumeEvent = {
  type: 'claim' | 'pod' | 'stop' | 'delete' | 'clear'
}
const MAX_VOLUMES = 3

export function volumeMachine(mode: Mode, policy: Policy): Machine<VolumeState, VolumeEvent> {
  /** Binds the claim to a free volume, or has the provisioner make one. */
  const bind = (s: VolumeState): { state: VolumeState; old: boolean } => {
    const free = s.volumes.find((v) => v.state === 'Available')
    const id = free?.id ?? s.made + 1
    return {
      old: free !== undefined,
      state: {
        ...s,
        claim: { state: 'Bound', volume: id },
        made: free ? s.made : id,
        volumes: free
          ? s.volumes.map((v) => (v === free ? { ...v, state: 'Bound' as const } : v))
          : [...s.volumes, { id, data: false, state: 'Bound' as const }],
      },
    }
  }
  const write = (s: VolumeState): VolumeState => ({
    ...s,
    pod: true,
    volumes: s.volumes.map((v) => (v.id === s.claim?.volume ? { ...v, data: true } : v)),
  })
  const removeClaim = (s: VolumeState): VolumeState => ({
    ...s,
    claim: null,
    volumes:
      policy === 'Delete'
        ? s.volumes.filter((v) => v.id !== s.claim?.volume)
        : s.volumes.map((v) =>
            v.id === s.claim?.volume ? { ...v, state: 'Released' as const } : v,
          ),
  })
  const gone =
    policy === 'Delete'
      ? 'The policy is Delete, so the volume and the disk are removed with it. The data is lost.'
      : 'The policy is Retain, so the volume stays as Released, with its data.'
  return {
    initial: { claim: null, pod: false, volumes: [], made: 0 },
    intro: `The class has ${mode} and ${policy}. Nothing exists yet. Create the claim.`,
    step(s, e) {
      switch (e.type) {
        case 'claim': {
          if (s.claim) return null
          if (mode === 'WaitForFirstConsumer')
            return {
              state: { ...s, claim: { state: 'Pending', volume: null } },
              note: 'The claim is Pending and waits for a pod. This is normal in this mode: no disk is made yet.',
            }
          if (s.volumes.length >= MAX_VOLUMES && !s.volumes.some((v) => v.state === 'Available'))
            return null
          const { state, old } = bind(s)
          return {
            state,
            note: old
              ? `The claim fits the free volume pv-${state.claim?.volume} and is bound to it.`
              : `The provisioner made pv-${state.claim?.volume} at once, before anyone knows where the pod will run. The disk is empty.`,
          }
        }
        case 'pod': {
          if (!s.claim || s.pod || s.claim.state === 'Terminating') return null
          const pending = s.claim.state === 'Pending'
          if (
            pending &&
            s.volumes.length >= MAX_VOLUMES &&
            !s.volumes.some((v) => v.state === 'Available')
          )
            return null
          const { state } = pending ? bind(s) : { state: s }
          const found = state.volumes.find((v) => v.id === state.claim?.volume)?.data
          return {
            state: write(state),
            note: `${pending ? `The pod got a node first, and then the claim got pv-${state.claim?.volume}. ` : ''}${
              found
                ? 'The pod finds the old orders on the disk.'
                : 'The pod finds an empty disk and writes orders to it.'
            }`,
          }
        }
        case 'stop': {
          if (!s.pod) return null
          const stopped = { ...s, pod: false }
          return s.claim?.state === 'Terminating'
            ? {
                state: removeClaim(stopped),
                note: `The last pod is gone, so the claim can be deleted now. ${gone}`,
              }
            : {
                state: stopped,
                note: 'The pod is gone. The claim, the volume and the data stay for the next pod.',
              }
        }
        case 'delete':
          if (!s.claim || s.claim.state === 'Terminating') return null
          if (s.pod)
            return {
              state: { ...s, claim: { ...s.claim, state: 'Terminating' } },
              note: 'The claim is Terminating but stays while a pod uses it. Nothing has happened to the disk.',
            }
          return s.claim.state === 'Pending'
            ? {
                state: { ...s, claim: null },
                note: 'The claim never had a volume, so nothing else is removed.',
              }
            : { state: removeClaim(s), note: `The claim is gone. ${gone}` }
        case 'clear':
          return s.volumes.some((v) => v.state === 'Released')
            ? {
                state: {
                  ...s,
                  volumes: s.volumes.map((v) =>
                    v.state === 'Released' ? { ...v, state: 'Available' as const } : v,
                  ),
                },
                note: 'Without its claimRef the volume is Available. The next claim that fits can have it, with the data on it.',
              }
            : null
      }
    },
    next(s) {
      if (s.claim?.state === 'Terminating') return { type: 'stop' }
      const kept = s.volumes.find((v) => v.state !== 'Bound')
      if (kept?.state === 'Released') return { type: 'clear' }
      if (!s.claim) return { type: 'claim' }
      if (!s.pod) {
        const used = s.volumes.find((v) => v.id === s.claim?.volume)
        // A first round ends with the claim deleted; the second one ends with a running pod.
        return used?.data && s.made === 1 && policy === 'Delete'
          ? { type: 'delete' }
          : { type: 'pod' }
      }
      return s.made === 1 && policy === 'Delete' ? { type: 'stop' } : null
    },
  }
}
export const VOLUMES = {
  'Immediate Delete': volumeMachine('Immediate', 'Delete'),
  'Immediate Retain': volumeMachine('Immediate', 'Retain'),
  'WaitForFirstConsumer Delete': volumeMachine('WaitForFirstConsumer', 'Delete'),
  'WaitForFirstConsumer Retain': volumeMachine('WaitForFirstConsumer', 'Retain'),
} satisfies Record<`${Mode} ${Policy}`, unknown>

// ---------- Claims and volumes ----------

export type AskMode = 'RWO' | 'RWX'
export interface Pv {
  name: string
  size: number
  mode: AskMode
  cls: string
}
export const PVS: readonly Pv[] = [
  { name: 'pv-a', size: 10, mode: 'RWO', cls: 'manual' },
  { name: 'pv-b', size: 50, mode: 'RWO', cls: 'manual' },
  { name: 'pv-c', size: 50, mode: 'RWX', cls: 'nfs' },
]
export function misfit(pv: Pv, ask: { size: number; mode: AskMode; cls: string }): string | null {
  if (pv.cls !== ask.cls) return `class ${pv.cls}`
  if (pv.mode !== ask.mode) return `only ${pv.mode}`
  return pv.size < ask.size ? 'too small' : null
}
/** The smallest volume that fits. */
export const pick = (ask: Parameters<typeof misfit>[1]) =>
  PVS.filter((pv) => !misfit(pv, ask)).sort((a, b) => a.size - b.size)[0] ?? null

export type Access = 'RWO' | 'RWX' | 'RWOP'
export const ACCESS: Record<Access, { pods: readonly boolean[]; note: string }> = {
  RWO: {
    pods: [true, true, false],
    note: 'One node may use the volume. Both pods on node-1 share it, and the pod on node-2 waits.',
  },
  RWX: {
    pods: [true, true, true],
    note: 'All pods on all nodes may write. The storage must be able to do it, for example NFS.',
  },
  RWOP: {
    pods: [true, false, false],
    note: 'One pod in the whole cluster. Even the second pod on the same node waits.',
  },
}

// ---------- Autoscaler ----------

export const TARGET = 60
export const MIN = 3
export const MAX = 10
export const REQUEST = 100
export const desired = (pods: number, use: number) =>
  Math.abs(use / TARGET - 1) <= 0.1 ? pods : Math.ceil((pods * use) / TARGET)
const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n))

export interface HpaState {
  load: number
  pods: number
  time: number
  /** What the formula asked for in earlier rounds, for the window. */
  asked: readonly { at: number; pods: number }[]
}
export type HpaEvent = { type: 'load'; load: number } | { type: 'round' } | { type: 'wait' }
export const usage = (s: Pick<HpaState, 'load' | 'pods'>) =>
  Math.round((s.load / (s.pods * REQUEST)) * 100)

export function round(s: HpaState): HpaState {
  const time = s.time + 15
  const want = clamp(desired(s.pods, usage(s)))
  const asked = [...s.asked.filter((a) => time - a.at < 300), { at: time, pods: want }]
  const calm = Math.max(...asked.map((a) => a.pods))
  const pods =
    want > s.pods
      ? Math.min(want, Math.max(s.pods * 2, s.pods + 4))
      : Math.min(s.pods, Math.max(want, calm))
  return { ...s, time, asked, pods }
}

const HPA_BASE: Machine<HpaState, HpaEvent> = {
  initial: { load: 170, pods: 3, time: 0, asked: [] },
  intro:
    'Three pods, each with a request of 100m CPU, share a load of 170m. That is 57%, close to the target of 60%. Change the load.',
  step(s, e) {
    if (e.type === 'load')
      return e.load === s.load
        ? null
        : {
            state: { ...s, load: e.load },
            note: `The load is ${e.load}m now, which is ${usage({ ...s, load: e.load })}% of the requests of ${s.pods} pods. The autoscaler has not looked yet.`,
          }
    if (e.type === 'wait') {
      let after = s
      for (let i = 0; i < 20; i++) after = round(after)
      return {
        state: after,
        note:
          after.pods < s.pods
            ? `Five quiet minutes passed, and the high numbers left the window. The autoscaler went from ${s.pods} to ${after.pods} pods.`
            : after.pods > s.pods
              ? `After five minutes there are ${after.pods} pods.`
              : `Five minutes passed, and ${s.pods} pods are still right.`,
      }
    }
    const use = usage(s)
    const raw = desired(s.pods, use)
    const want = clamp(raw)
    const after = round(s)
    const sum = `ceil(${s.pods} × ${use} / ${TARGET}) = ${Math.ceil((s.pods * use) / TARGET)}`
    const capped =
      raw !== want ? ` The ${raw > want ? `maximum is ${MAX}` : `minimum is ${MIN}`}.` : ''
    return {
      state: after,
      note:
        raw === s.pods && Math.abs(use / TARGET - 1) <= 0.1
          ? `${use}% is within 10% of the target, so nothing changes.`
          : after.pods > s.pods
            ? `${sum}.${capped}${after.pods < want ? ` One round adds at most 4 pods or doubles the number, so ${after.pods} for now.` : ` There are ${after.pods} pods now.`}`
            : after.pods < s.pods
              ? `${sum}.${capped} No higher number is left in the last 5 minutes, so there are ${after.pods} pods now.`
              : want < s.pods
                ? `${sum}.${capped} But in the last 5 minutes a round asked for more, so ${s.pods} pods stay.`
                : `${sum}.${capped} Nothing changes.`,
    }
  },
  next(s) {
    if (s.time === 0 && s.load === 170) return { type: 'load', load: 420 }
    if (round(s).pods !== s.pods) return { type: 'round' }
    if (s.load === 420) return { type: 'load', load: 100 }
    if (s.load === 100 && s.pods > MIN) {
      // First show that one round is not enough, then let the window pass.
      return s.asked.at(-1)?.pods === s.pods ? { type: 'round' } : { type: 'wait' }
    }
    return null
  },
}
export const AUTOSCALER = predictOnce(HPA_BASE, {
  place: 'Deployment',
  ask: (s, after) => {
    const next = after({ type: 'round' })
    if (s.load <= 170 || s.pods !== MIN || !next || next.pods === s.pods) return null
    const answer = String(next.pods)
    return {
      text: `The load is ${s.load}m on ${s.pods} pods. How many pods are there after the next round?`,
      options: [...new Set([String(s.pods), String(s.pods + 1), answer, String(MAX)])],
      answer,
      why: `Use is ${usage(s)}% and the target ${TARGET}%, so the number is computed in one step: ceil(${s.pods} × ${usage(s)} / ${TARGET}).${desired(s.pods, usage(s)) > next.pods ? ' A round adds at most 4 pods or doubles the number.' : ''}`,
    }
  },
  decides: (e) => e.type === 'round' || e.type === 'wait',
})

// ---------- Quota and defaults ----------

export interface Admission {
  request: boolean
  limitRange: boolean
}
export function admit({ request, limitRange }: Admission) {
  const value = request ? '250m, from the pod' : limitRange ? '100m, from the LimitRange' : null
  return {
    value,
    accepted: value !== null,
    note: request
      ? 'The pod names its own request, so the quota can count it. The LimitRange changes nothing.'
      : limitRange
        ? 'The LimitRange works first and fills in 100m. Then the quota can count the pod.'
        : 'The quota counts CPU requests, and this pod has none. It is refused, although the quota is almost empty.',
  }
}
