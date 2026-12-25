// A release with a broken image tag is live, and there are three ways to undo it. What each one
// changes follows Argo CD 3.6: autoSync() in
// https://github.com/argoproj/argo-cd/blob/v3.6.7/controller/appcontroller.go , Rollback() in
// server/application/application.go ("rollback cannot be initiated when auto-sync is enabled"),
// and https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/ . A rollback applies an
// earlier commit from the sync history and gets a history entry itself; a self-heal gets none.
// kubectl rollout undo restores the pod template only, not the replicas:
// https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment
//
// Simplified on purpose: ids and tags are examples, a rollout takes no time, and the Deployment
// uses maxSurge 1 and maxUnavailable 0, so the old pods serve while the new tag cannot be pulled.
import type { Machine, Outcome } from '../kit/sim'
import { sha } from './gitops-reconcile-loop'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const GOOD = '8a1b0c2'
export const BAD = '9f3c2e1'
export const BAD_COMMIT = '4c1d9e7'

export interface Commit {
  id: string
  message: string
  tag: string
  replicas: number
}

export interface Live {
  tag: string
  replicas: number
}

type Story = 'kubectl' | 'rollback' | 'revert' | 'unrelated'

export interface State {
  auto: boolean
  commits: readonly Commit[]
  /** Index of the commit Argo CD fetched last. */
  seen: number
  live: Live
  /** Commit id of the last sync, and the numbered sync history. */
  synced: string
  history: readonly { id: number; commit: string }[]
  pending: boolean
  last: Event['type'] | null
  did: readonly Story[]
}

export type Event = { type: Story | 'toggle-auto' | 'poll' | 'act' | 'sync' }

export const head = (s: State): Commit => s.commits.at(-1) as Commit
export const seen = (s: State): Commit => s.commits[s.seen] as Commit
const same = (a: Live, b: Live) => a.tag === b.tag && a.replicas === b.replicas
export const syncStatus = (s: State) => (same(seen(s), s.live) ? 'Synced' : 'OutOfSync')
export const health = (s: State) => (s.live.tag === BAD ? 'Degraded' : 'Healthy')

/** The pods of the two ReplicaSets, while the bad tag cannot be pulled. */
export const pods = ({ tag, replicas }: Live) =>
  tag === BAD ? { serving: replicas, failing: 1 } : { serving: replicas, failing: 0 }

export const START: State = {
  auto: true,
  commits: [
    { id: 'b7e20a1', message: `release ${GOOD}`, tag: GOOD, replicas: 3 },
    { id: BAD_COMMIT, message: `release ${BAD}`, tag: BAD, replicas: 3 },
  ],
  seen: 1,
  live: { tag: BAD, replicas: 3 },
  synced: BAD_COMMIT,
  history: [
    { id: 41, commit: 'b7e20a1' },
    { id: 42, commit: BAD_COMMIT },
  ],
  pending: false,
  last: null,
  did: [],
}

const describe = (l: Live) => `tag ${l.tag}, ${l.replicas} replicas`

function step(s: State, { type }: Event): Outcome<State> | null {
  const did = (d: Story) => (s.did.includes(d) ? s.did : [...s.did, d])
  const record = (commit: string) => [...s.history, { id: (s.history.at(-1)?.id ?? 0) + 1, commit }]
  const { live } = s
  switch (type) {
    case 'revert': {
      const top = head(s)
      if (top.tag === GOOD) return null
      const commit = {
        ...top,
        id: sha(40 + s.commits.length),
        message: `Revert ${BAD_COMMIT}`,
        tag: GOOD,
      }
      return {
        state: { ...s, commits: [...s.commits, commit], last: type, did: did(type) },
        note: `git revert adds commit ${commit.id}, and you push it. Git holds the good tag again, and its log says what was undone. The cluster has not changed yet.`,
      }
    }
    case 'unrelated': {
      const top = head(s)
      const replicas = top.replicas === 3 ? 4 : 3
      const commit = {
        ...top,
        id: sha(40 + s.commits.length),
        message: `replicas ${replicas}`,
        replicas,
      }
      return {
        state: { ...s, commits: [...s.commits, commit], last: type, did: did(type) },
        note: `A colleague merges an unrelated change: ${replicas} replicas. The tag in Git is still ${top.tag}.`,
      }
    }
    case 'kubectl':
      if (live.tag !== BAD) return null
      return {
        state: {
          ...s,
          live: { ...live, tag: GOOD },
          pending: true,
          last: type,
          did: did(type),
        },
        note: `kubectl rollout undo puts the old pod template back in the live Deployment: tag ${GOOD}. Git is not involved. ${head(s).tag === BAD ? `It still says ${BAD}.` : 'It already holds the good tag.'}`,
      }
    case 'rollback': {
      if (live.tag !== BAD) return null
      if (s.auto)
        return {
          state: { ...s, last: type, did: did(type) },
          note: 'Refused: rollback cannot be initiated when auto-sync is enabled. The next automated sync would deploy the newest commit again.',
        }
      const old = s.commits[0] as Commit
      return {
        state: {
          ...s,
          live: { tag: old.tag, replicas: old.replicas },
          synced: old.id,
          history: record(old.id),
          pending: false,
          last: type,
          did: did(type),
        },
        note: `Argo CD deploys history entry 41 again, which is commit ${old.id}: ${describe(old)}. This changes nothing in Git, and the app is ${same(seen(s), old) ? 'Synced' : head(s).tag === BAD ? 'OutOfSync until Git is fixed' : 'OutOfSync until Argo CD fetches the newest commit'}.`,
      }
    }
    case 'toggle-auto':
      return {
        state: { ...s, auto: !s.auto, pending: true, last: type },
        note: s.auto
          ? 'You turn automated sync off for this app. From now on Argo CD only compares and reports.'
          : 'You turn automated sync with self-heal on again. Argo CD will now act on every difference.',
      }
    case 'poll': {
      if (s.seen === s.commits.length - 1) return null
      const state: State = { ...s, seen: s.commits.length - 1, pending: true }
      return {
        state,
        note: `Argo CD fetches main and sees commit ${head(s).id}: ${describe(head(s))}. ${syncStatus(state) === 'Synced' ? 'The cluster already runs that.' : 'The cluster runs something else.'}`,
      }
    }
    case 'act': {
      if (!s.pending || s.seen !== s.commits.length - 1) return null
      const want = seen(s)
      const still: State = { ...s, pending: false, last: type }
      if (same(want, live))
        return {
          state: still,
          note: `Git and cluster agree on ${describe(want)}. There is nothing to apply${s.auto ? '' : ', although automated sync is off'}.`,
        }
      if (!s.auto)
        return {
          state: still,
          note: `Argo CD reports OutOfSync and changes nothing, because automated sync is off. The cluster stays at ${describe(live)}.`,
        }
      const heal = s.synced === want.id
      return {
        state: {
          ...still,
          live: { tag: want.tag, replicas: want.replicas },
          synced: want.id,
          history: heal ? s.history : record(want.id),
        },
        note: heal
          ? `Self-heal sees that the live Deployment differs from commit ${want.id} and applies Git again: ${describe(want)}. ${want.tag === BAD ? 'The bad tag is back.' : 'The good tag stays.'}`
          : `Automated sync applies commit ${want.id}: ${describe(want)}. ${want.tag === BAD ? 'Git still holds the bad tag, so the cluster gets it too.' : 'The good version runs, and Git says so.'}`,
      }
    }
    case 'sync': {
      const want = head(s)
      if (same(want, live)) return null
      return {
        state: {
          ...s,
          seen: s.commits.length - 1,
          live: { tag: want.tag, replicas: want.replicas },
          synced: want.id,
          history: record(want.id),
          pending: false,
          last: type,
        },
        note: `You sync by hand. Argo CD applies the newest commit, ${want.id}: ${describe(want)}. ${want.tag === BAD ? 'That is the bad tag.' : 'The good version runs, and Git says so.'}`,
      }
    }
  }
}

const STORY: readonly Story[] = ['kubectl', 'rollback', 'revert', 'unrelated']

function next(s: State): Event | null {
  if (s.seen !== s.commits.length - 1) return { type: 'poll' }
  if (s.pending) return { type: 'act' }
  const type = STORY.find((t) => !s.did.includes(t) && step(s, { type: t }) !== null)
  return type ? { type } : null
}

const tagOf = (tag: string) => `${tag}, the ${tag === GOOD ? 'good' : 'bad'} one`

export const ROLLBACK: Machine<Asked<State>, Event | PredictEvent> = predictOnce(
  {
    initial: START,
    intro: `Release ${BAD} is live, and its image cannot be pulled. The old pods still serve. Press Forward to try the three ways back, or choose one yourself.`,
    step,
    next,
  },
  {
    place: 'cluster',
    ask(s) {
      if (s.last !== 'kubectl' || !s.pending) return null
      const kept = !s.auto || head(s).tag === GOOD
      return {
        text: 'which tag does the Deployment ask for once Argo CD has reacted?',
        options: [tagOf(GOOD), tagOf(BAD)],
        answer: tagOf(kept ? GOOD : BAD),
        why: !kept
          ? 'Self-heal compares with Git, and Git still holds the bad tag.'
          : head(s).tag === GOOD
            ? 'Git holds the good tag already, so Argo CD wants the same as you.'
            : 'With automated sync off, Argo CD reports the drift and leaves it.',
      }
    },
    decides: (e) => e.type === 'act',
  },
)

export const code = (s: State): string[] => [
  '# Application orders-api',
  'syncPolicy:',
  s.auto ? '  automated: {selfHeal: true}' : '  # no automated sync',
  '# newest commit, overlays/prod',
  `newTag: ${head(s).tag}`,
  '# argocd app history orders-api',
  ...s.history.slice(-3).map((h) => `${h.id}  ${h.commit}`),
]
