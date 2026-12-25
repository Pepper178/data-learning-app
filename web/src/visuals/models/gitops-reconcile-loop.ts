// Argo CD compares the last commit it has seen with the live cluster, resource by resource,
// and its sync policy decides what happens with a difference. Follows autoSync() in
// https://github.com/argoproj/argo-cd/blob/v3.6.7/controller/appcontroller.go and
// https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/ :
// - a commit that was not synced yet is applied whole;
// - after that commit was synced, only selfHeal reacts to a live change, and it applies only
//   the resources that differ;
// - without prune, a resource that Git no longer has is reported and left alone. If that is the
//   only difference, no automated sync starts.
//
// Simplified on purpose: new pods are healthy at once, every sync succeeds, and commit ids and
// replica numbers are examples.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export type Mode = 'manual' | 'automated'

export interface Policy {
  mode: Mode
  selfHeal: boolean
  prune: boolean
}

export interface Commit {
  rev: number
  replicas: number
  /** Git has the ConfigMap orders-flags. */
  flags: boolean
}

export interface Live {
  /** null: the Deployment does not exist. */
  replicas: number | null
  flags: boolean
}

type Story = 'commit-replicas' | 'scale' | 'commit-flags' | 'delete'

export interface State {
  policy: Policy
  git: Commit
  /** The commit Argo CD fetched last. */
  seen: Commit
  live: Live
  /** The commit of the last sync. */
  synced: number
  /** Something changed that the controller has not acted on yet. */
  pending: boolean
  last: Event['type'] | null
  did: readonly Story[]
}

export type Event = { type: Story | 'poll' | 'act' | 'sync' }

/** An example commit id, different for every commit. */
export const sha = (rev: number) =>
  (((rev + 3) * 0x9e3779b1) >>> 0).toString(16).padStart(8, '0').slice(0, 7)

export type Resource = 'Deployment orders-api' | 'ConfigMap orders-flags'
export type Difference = 'same' | 'differs' | 'missing' | 'extra' | 'gone'

export function compare(want: Commit, live: Live): Record<Resource, Difference> {
  return {
    'Deployment orders-api':
      live.replicas === null ? 'missing' : live.replicas === want.replicas ? 'same' : 'differs',
    'ConfigMap orders-flags': want.flags
      ? live.flags
        ? 'same'
        : 'missing'
      : live.flags
        ? 'extra'
        : 'gone',
  }
}

const isDifferent = (d: Difference) => d !== 'same' && d !== 'gone'
export const differences = (s: State) =>
  Object.values(compare(s.seen, s.live)).filter(isDifferent).length
export const syncStatus = (s: State) => (differences(s) === 0 ? 'Synced' : 'OutOfSync')
export const health = (s: State) => (s.live.replicas === null ? 'Missing' : 'Healthy')

/** What the controller does when it looks at the app now. */
export function decide(s: State): 'nothing' | 'report' | 'apply' | 'heal' {
  const found = Object.values(compare(s.seen, s.live)).filter(isDifferent)
  if (found.length === 0) return 'nothing'
  if (s.policy.mode === 'manual') return 'report'
  if (!s.policy.prune && found.every((d) => d === 'extra')) return 'report'
  if (s.synced !== s.seen.rev) return 'apply'
  return s.policy.selfHeal ? 'heal' : 'report'
}

const apply = (want: Commit, live: Live, prune: boolean): Live => ({
  replicas: want.replicas,
  flags: want.flags || (live.flags && !prune),
})

const plural = (n: number) => `${n} resource${n === 1 ? '' : 's'}`

/** What a sync changed, in words. */
function changes(before: Live, after: Live, want: Commit): string {
  const parts: string[] = []
  if (before.replicas === null)
    parts.push(`the Deployment is created with ${after.replicas} replicas`)
  else if (before.replicas !== after.replicas)
    parts.push(`replicas go from ${before.replicas} to ${after.replicas}`)
  if (!before.flags && after.flags) parts.push('orders-flags is created')
  if (before.flags && !after.flags) parts.push('orders-flags is pruned')
  if (after.flags && !want.flags) parts.push('orders-flags stays, because prune is off')
  return parts.join(', ')
}

export const nextReplicas = (s: State) => (s.git.replicas === 3 ? 2 : 3)
export const scaleTo = (s: State) => (s.live.replicas === 5 ? 1 : 5)

function step(s: State, { type }: Event): Outcome<State> | null {
  const did = (d: Story) => (s.did.includes(d) ? s.did : [...s.did, d])
  switch (type) {
    case 'commit-replicas': {
      const git = { ...s.git, rev: s.git.rev + 1, replicas: nextReplicas(s) }
      return {
        state: { ...s, git, last: type, did: did(type) },
        note: `Commit ${sha(git.rev)} on main sets replicas to ${git.replicas}. Argo CD has not fetched it yet, so it still compares with ${sha(s.seen.rev)}.`,
      }
    }
    case 'commit-flags': {
      const git = { ...s.git, rev: s.git.rev + 1, flags: !s.git.flags }
      return {
        state: { ...s, git, last: type, did: did(type) },
        note: `Commit ${sha(git.rev)} ${git.flags ? 'adds' : 'deletes'} the file of the ConfigMap orders-flags. In the cluster nothing has changed yet.`,
      }
    }
    case 'scale': {
      if (s.live.replicas === null) return null
      const to = scaleTo(s)
      return {
        state: {
          ...s,
          live: { ...s.live, replicas: to },
          pending: true,
          last: type,
          did: did(type),
        },
        note: `Someone runs kubectl scale. The live Deployment now wants ${to} replica${to === 1 ? '' : 's'}, and Git does not know about it. Argo CD watches the cluster, so it sees this at once.`,
      }
    }
    case 'delete':
      if (s.live.replicas === null) return null
      return {
        state: {
          ...s,
          live: { ...s.live, replicas: null },
          pending: true,
          last: type,
          did: did(type),
        },
        note: 'Someone runs kubectl delete deploy orders-api. The Deployment and its pods are gone, and the health of the app turns Missing.',
      }
    case 'poll': {
      if (s.seen.rev === s.git.rev) return null
      const state: State = { ...s, seen: s.git, pending: true }
      const n = differences(state)
      return {
        state,
        note: `Argo CD fetches main and renders commit ${sha(s.git.rev)}. ${n === 0 ? 'The live cluster already matches it.' : `Now ${plural(n)} differ${n === 1 ? 's' : ''} from the cluster.`}`,
      }
    }
    case 'act': {
      // Forward fetches Git first, so one look always covers both sides.
      if (!s.pending || s.seen.rev !== s.git.rev) return null
      const what = decide(s)
      const still: State = { ...s, pending: false, last: type }
      const n = differences(s)
      if (what === 'nothing')
        return {
          state: still,
          note: `Nothing differs from commit ${sha(s.seen.rev)}. The app is Synced, and there is nothing to apply.`,
        }
      if (what === 'report')
        return {
          state: still,
          note: `Argo CD reports ${plural(n)} as OutOfSync and changes nothing. ${
            s.policy.mode === 'manual'
              ? 'There is no automated policy, so it waits for someone to sync.'
              : !s.policy.prune &&
                  Object.values(compare(s.seen, s.live))
                    .filter(isDifferent)
                    .every((d) => d === 'extra')
                ? 'The only difference is an object that Git no longer has, and prune is off.'
                : `Commit ${sha(s.seen.rev)} was already synced, and selfHeal is off. The next new commit will undo the change.`
          }`,
        }
      const live = apply(s.seen, s.live, s.policy.prune)
      return {
        state: { ...still, live, synced: s.seen.rev },
        note:
          what === 'apply'
            ? `Commit ${sha(s.seen.rev)} was not synced yet, so automated sync applies all of it: ${changes(s.live, live, s.seen)}.`
            : `Commit ${sha(s.seen.rev)} was already synced, so this is a live change. Self-heal applies what differs, within seconds: ${changes(s.live, live, s.seen)}.`,
      }
    }
    case 'sync': {
      const live = apply(s.git, s.live, true)
      if (live.replicas === s.live.replicas && live.flags === s.live.flags) return null
      return {
        state: { ...s, seen: s.git, live, synced: s.git.rev, pending: false, last: type },
        note: `You sync by hand, with prune. Argo CD applies commit ${sha(s.git.rev)}: ${changes(s.live, live, s.git)}.`,
      }
    }
  }
}

const STORY: readonly Story[] = ['commit-replicas', 'scale', 'commit-flags', 'delete']

function next(s: State): Event | null {
  if (s.seen.rev !== s.git.rev) return { type: 'poll' }
  if (s.pending) return { type: 'act' }
  const type = STORY.find((d) => !s.did.includes(d))
  return type && step(s, { type }) ? { type } : null
}

export function start(policy: Policy): State {
  const git: Commit = { rev: 0, replicas: 2, flags: true }
  return {
    policy,
    git,
    seen: git,
    live: { replicas: 2, flags: true },
    synced: 0,
    pending: false,
    last: null,
    did: [],
  }
}

const byGit = (n: number) => `${n}, as Git says`
const byHand = (n: number) => `${n}, as set by hand`

export const DEFAULTS: Policy = { mode: 'automated', selfHeal: false, prune: false }

export const reconcile = (policy: Policy): Machine<Asked<State>, Event | PredictEvent> =>
  predictOnce(
    {
      initial: start(policy),
      intro:
        'Git and the cluster agree. Press Forward to follow two commits and two changes by hand, or make your own changes below.',
      step,
      next,
    },
    {
      place: 'cluster',
      ask(s) {
        const { replicas } = s.live
        if (s.last !== 'scale' || !s.pending || replicas === null || replicas === s.git.replicas)
          return null
        let after = s
        while (after.pending) {
          const e = next(after)
          const out = e && step(after, e)
          if (!out) break
          after = out.state
        }
        const kept = after.live.replicas === replicas
        return {
          text: 'how many replicas does the cluster want after Argo CD has reacted?',
          options: [byGit(s.git.replicas), byHand(replicas)],
          answer: kept ? byHand(replicas) : byGit(s.git.replicas),
          why: !kept
            ? decide(s) === 'heal'
              ? 'With selfHeal on, a live change alone is enough to start a sync.'
              : 'A commit that was not synced yet is applied whole, and that undoes the live change.'
            : policy.mode === 'manual'
              ? 'Without an automated policy, Argo CD only reports the difference.'
              : 'Automated sync reacts to new commits. A live change alone needs selfHeal.',
        }
      },
      decides: (e) => e.type === 'act',
    },
  )

export function code({ mode, selfHeal, prune }: Policy): string[] {
  return [
    'kind: Application',
    'metadata: {name: orders-api}',
    'spec:',
    '  source:',
    '    targetRevision: main',
    '    path: orders-api',
    ...(mode === 'manual'
      ? ['  # no syncPolicy: sync by hand']
      : [
          '  syncPolicy:',
          '    automated:',
          `      selfHeal: ${selfHeal}`,
          `      prune: ${prune}`,
        ]),
  ]
}

/** The line of the manifest that explains the last event. */
export function currentLine(before: State | null, event: Event | null): number | undefined {
  if (!before || !event) return undefined
  if (event.type === 'poll') return 4
  if (event.type !== 'act') return undefined
  if (before.policy.mode === 'manual') return 6
  const what = decide(before)
  if (what === 'apply') return 7
  if (what === 'heal') return 8
  if (what === 'nothing') return undefined
  const found = Object.values(compare(before.seen, before.live)).filter(isDifferent)
  return found.every((d) => d === 'extra') ? 9 : 8
}
