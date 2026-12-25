// Two Kafka members as a Deployment or a StatefulSet, with an emptyDir or a claimed disk: what
// a replacement pod is called, where it runs and what it finds. Checked against Kubernetes 1.38:
// https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/ (stable names, one
// claim per pod, ordered creation, claims kept when a pod goes or the set shrinks),
// .../docs/concepts/storage/volumes/#emptydir (deleted with the pod),
// .../docs/concepts/storage/storage-classes/#volume-binding-mode (WaitForFirstConsumer) and
// .../docs/concepts/storage/persistent-volumes/#access-modes (ReadWriteOnce: one node).
//
// Simplified on purpose:
// - Terminating pods are left out: a deleted pod is gone, and its disk detached, in one step.
// - The scheduler takes the emptiest node and, if there is a choice, not the one the last pod
//   left, so that you can see a disk move. Pod names are shortened.
// - Real Kafka members would also copy data from each other; here only the volume counts.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const NODES = ['node-1', 'node-2', 'node-3'] as const
export type NodeName = (typeof NODES)[number]
export const MEMBERS = 2

export interface Setup {
  kind: 'Deployment' | 'StatefulSet'
  volume: 'emptyDir' | 'claim'
}

export interface Pod {
  name: string
  node: NodeName | null
  /** stuck: ContainerCreating, its disk is attached to another node. */
  status: 'new' | 'placed' | 'running' | 'stuck'
  claim: string | null
  /** Who wrote the messages in its emptyDir. */
  emptyDir: string | null
  /** What its volume held when it started. */
  found: 'data' | 'nothing' | null
  replacement: boolean
}

export interface Claim {
  name: string
  /** The PersistentVolume it is bound to; null while Pending. */
  volume: string | null
  node: NodeName | null
  /** Who wrote the first messages on the disk. */
  data: string | null
}

export type Fate = 'data' | 'nothing' | 'stuck'

export interface State {
  setup: Setup
  replicas: number
  pods: readonly Pod[]
  claims: readonly Claim[]
  made: number
  left: NodeName | null
  /** What the replacement for the last deleted pod will find; null when none is awaited. */
  fate: Fate | null
}

export type Event =
  | { type: 'create' }
  | { type: 'place' }
  | { type: 'start' }
  | { type: 'delete' }
  | { type: 'scale'; to: 1 | 2 }

const SUFFIX = ['k2xq', 'p8wd', 'w7rn', 't4mz', 'c9vb', 'h3js', 'q6lf', 'x5gd']
const list = (names: readonly string[]) => names.join(' and ')

/** Names the controller still has to create, in order. */
function missing(s: State): string[] {
  if (s.setup.kind === 'Deployment')
    return SUFFIX.map((_, i) => `kafka-${SUFFIX[(s.made + i) % SUFFIX.length]}`)
      .filter((name) => !s.pods.some((p) => p.name === name))
      .slice(0, Math.max(0, s.replicas - s.pods.length))
  // Ordered: the lowest free number, and only when every pod before it runs.
  for (let i = 0; i < s.replicas; i++) {
    const pod = s.pods.find((p) => p.name === `kafka-${i}`)
    if (!pod) return [`kafka-${i}`]
    if (pod.status !== 'running') return []
  }
  return []
}

function create(s: State): Outcome<State> | null {
  const names = missing(s)
  if (names.length === 0) return null
  const own = s.setup.kind === 'StatefulSet'
  const claimOf = (name: string) =>
    s.setup.volume === 'emptyDir' ? null : own ? `data-${name}` : 'kafka-data'
  const wanted = [...new Set(names.map(claimOf).filter((c) => c !== null))]
  const fresh = wanted.filter((c) => !s.claims.some((x) => x.name === c))
  const kept = own ? wanted.filter((c) => !fresh.includes(c)) : []
  return {
    state: {
      ...s,
      made: s.made + names.length,
      claims: [
        ...s.claims,
        ...fresh.map((name) => ({ name, volume: null, node: null, data: null })),
      ],
      pods: [
        ...s.pods,
        ...names.map((name, i) => ({
          name,
          node: null,
          status: 'new' as const,
          claim: claimOf(name),
          emptyDir: null,
          found: null,
          replacement: s.fate !== null && i === 0,
        })),
      ],
    },
    note:
      (own
        ? `The StatefulSet controller creates ${list(names)}: the first free number, always the same name.`
        : `The ReplicaSet controller creates ${list(names)}. The end of each name is random.`) +
      (fresh.length > 0
        ? ` ${own ? 'It also writes a claim for this pod' : 'Both pods name the same claim'}: ${list(fresh)}. The claim is Pending: no disk yet.`
        : kept.length > 0
          ? ` The claim ${list(kept)} still exists, and the new pod uses it again.`
          : ''),
  }
}

function place(s: State): Outcome<State> | null {
  const waiting = s.pods.filter((p) => p.status === 'new')
  if (waiting.length === 0) return null
  let pods = s.pods
  let claims = s.claims
  const placed: string[] = []
  const bound: string[] = []
  for (const pod of waiting) {
    const load = (n: NodeName) => pods.filter((p) => p.node === n).length + (n === s.left ? 0.5 : 0)
    const node = NODES.toSorted((a, b) => load(a) - load(b))[0] ?? NODES[0]
    pods = pods.map((p) => (p.name === pod.name ? { ...p, node, status: 'placed' as const } : p))
    placed.push(`${pod.name} on ${node}`)
    claims = claims.map((c) => {
      if (c.name !== pod.claim || c.volume) return c
      const volume = `disk-${claims.filter((x) => x.volume).length + 1}`
      bound.push(`${c.name} to ${volume}`)
      return { ...c, volume }
    })
  }
  return {
    state: { ...s, pods, claims },
    note:
      `The scheduler puts ${list(placed)}.` +
      (bound.length > 0
        ? ` This StorageClass waits for the first pod, so only now a disk is made, and the claim is bound: ${list(bound)}.`
        : ''),
  }
}

const freeFor = (c: Claim | undefined, p: Pod) => !c || c.node === null || c.node === p.node

function start(s: State): Outcome<State> | null {
  let claims = s.claims
  const notes: string[] = []
  let changed = false
  const pods = s.pods.map((p): Pod => {
    if (p.status !== 'placed' && p.status !== 'stuck') return p
    if (p.claim === null) {
      changed = true
      notes.push(
        `${p.name} starts with a new, empty directory on ${p.node}, and writes its messages there.`,
      )
      return { ...p, status: 'running', emptyDir: p.name, found: 'nothing' }
    }
    const claim = claims.find((c) => c.name === p.claim)
    if (!freeFor(claim, p)) {
      if (p.status === 'stuck') return p
      changed = true
      notes.push(
        `${p.name} stays in ContainerCreating: Multi-Attach error. The disk is ReadWriteOnce and attached to ${claim?.node}.`,
      )
      return { ...p, status: 'stuck' }
    }
    changed = true
    const old = claim?.data ?? null
    claims = claims.map((c) => (c === claim ? { ...c, node: p.node, data: c.data ?? p.name } : c))
    notes.push(
      old
        ? `${claim?.volume} is attached to ${p.node}, and ${p.name} finds the messages that are on it.`
        : `${claim?.volume} is attached to ${p.node}. It is new, and ${p.name} writes its messages there.`,
    )
    return { ...p, status: 'running', found: old ? 'data' : 'nothing' }
  })
  return changed ? { state: { ...s, pods, claims }, note: notes.join(' ') } : null
}

/** The pod is gone, and with it its emptyDir; its disk is free for another node. */
function without(s: State, gone: Pod): State {
  const pods = s.pods.filter((p) => p !== gone)
  return {
    ...s,
    pods,
    left: gone.node,
    claims: s.claims.map((c) =>
      c.name === gone.claim && !pods.some((p) => p.status === 'running' && p.claim === c.name)
        ? { ...c, node: null }
        : c,
    ),
  }
}

function step(s: State, e: Event): Outcome<State> | null {
  switch (e.type) {
    case 'create':
      return create(s)
    case 'place':
      return place(s)
    case 'start':
      return start(s)
    case 'delete': {
      const gone = s.pods.filter((p) => p.status === 'running').at(-1)
      if (!gone) return null
      const after = without(
        { ...s, pods: s.pods.map((p) => (p === gone ? p : { ...p, replacement: false })) },
        gone,
      )
      const pending: State = { ...after, fate: 'nothing' }
      return {
        state: { ...after, fate: fateOf(pending) },
        note:
          `${gone.name} is deleted, as in a node drain or an upgrade. ` +
          (gone.claim
            ? `Its claim ${gone.claim} and the disk stay, and the disk is detached from ${gone.node}.`
            : `Its emptyDir on ${gone.node} is deleted with it.`),
      }
    }
    case 'scale': {
      if (e.to === s.replicas || next(s) !== null) return null
      if (e.to > s.replicas)
        return {
          state: { ...s, replicas: e.to, fate: null },
          note: `You ask for ${e.to} replicas. The controller will see that one is missing.`,
        }
      // A StatefulSet removes the highest number, a ReplicaSet a pod that is not ready.
      const gone = s.pods.find((p) => p.status === 'stuck') ?? s.pods.at(-1)
      if (!gone) return null
      const ordered = s.pods.find((p) => p.name === `kafka-${s.replicas - 1}`)
      const victim = s.setup.kind === 'StatefulSet' ? (ordered ?? gone) : gone
      return {
        state: { ...without(s, victim), replicas: e.to, fate: null },
        note:
          `You ask for ${e.to} replica, and ${victim.name} is removed. ` +
          (victim.claim
            ? `The claim ${victim.claim} is kept, so scaling down deletes no data. You also keep paying for the disk.`
            : 'Its emptyDir is gone with it.'),
      }
    }
  }
}

function next(s: State): Event | null {
  if (s.pods.some((p) => p.status === 'new')) return { type: 'place' }
  if (
    s.pods.some(
      (p) =>
        p.status === 'placed' ||
        (p.status === 'stuck' &&
          freeFor(
            s.claims.find((c) => c.name === p.claim),
            p,
          )),
    ) &&
    missing(s).length === 0
  )
    return { type: 'start' }
  if (missing(s).length > 0) return { type: 'create' }
  return null
}

/** Lets the cluster work until the replacement runs or is stuck. */
function fateOf(from: State): Fate {
  let s = from
  for (let i = 0; i < 20; i++) {
    const pod = s.pods.find((p) => p.replacement)
    if (pod?.status === 'running') return pod.found === 'data' ? 'data' : 'nothing'
    if (pod?.status === 'stuck') return 'stuck'
    const e = next(s)
    const after = e && step(s, e)
    if (!after) break
    s = after.state
  }
  return 'stuck'
}

export const initial = (setup: Setup): State => ({
  setup,
  replicas: MEMBERS,
  pods: [],
  claims: [],
  made: 0,
  left: null,
  fate: null,
})

export const FATE: Record<Fate, string> = {
  data: 'The messages of the old pod',
  nothing: 'An empty volume',
  stuck: 'Nothing: it cannot start',
}

const WHY: Record<Fate, string> = {
  data: 'The new pod has the same name, so it uses the same claim, and the claim leads to the same disk.',
  nothing: 'An emptyDir lives and dies with its pod. A stable name does not change that.',
  stuck:
    'All pods of a Deployment share one claim, and a ReadWriteOnce disk is attached to one node at a time.',
}

export const cluster = (setup: Setup): Machine<Asked<State>, Event | PredictEvent> =>
  predictOnce<State, Event>(
    {
      initial: initial(setup),
      intro: `You apply a ${setup.kind} with ${MEMBERS} Kafka members. Press Forward until nothing more happens, then delete a pod and see what its replacement finds.`,
      step,
      next,
    },
    {
      place: 'cluster',
      ask: (s) =>
        s.fate && {
          text: 'what will the replacement pod find in its volume?',
          options: Object.values(FATE),
          answer: FATE[s.fate],
          why: WHY[s.fate],
        },
      decides(e, s) {
        const pod = step(s, e)?.state.pods.find((p) => p.replacement)
        return pod?.status === 'running' || pod?.status === 'stuck'
      },
    },
  )

const VOLUMES = ['      volumes:', '      - name: data']
export function manifest({ kind, volume }: Setup, replicas: number): string[] {
  const head = [
    'apiVersion: apps/v1',
    `kind: ${kind}`,
    'metadata: {name: kafka}',
    'spec:',
    `  replicas: ${replicas}`,
    '  template:',
    '    spec:',
    '      containers: [...]',
  ]
  if (volume === 'emptyDir') return [...head, ...VOLUMES, '        emptyDir: {}']
  return kind === 'Deployment'
    ? [...head, ...VOLUMES, '        persistentVolumeClaim:', '          claimName: kafka-data']
    : [
        ...head,
        '  volumeClaimTemplates:',
        '  - metadata: {name: data}',
        '    spec:',
        '      accessModes: [ReadWriteOnce]',
        '      storageClassName: fast-ssd',
      ]
}
