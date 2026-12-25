// Small models for the Learn steps of op5-gitops/06. Sources:
// https://github.com/bitnami-labs/sealed-secrets#readme (public key outside, private key in the
// controller), https://external-secrets.io/latest/api/externalsecret/ (refreshInterval),
// https://kubernetes.io/docs/concepts/configuration/secret/ (mounted Secrets are updated),
// https://kubernetes.io/docs/concepts/containers/images/ (tags and digests),
// https://git-scm.com/docs/git-revert and
// https://argo-cd.readthedocs.io/en/stable/user-guide/sync_windows/ .
// Values, digests, ids and node names are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. Sealed on a laptop, opened in the cluster ----------

export interface SealState {
  /** Where the sealed value is: nowhere yet, in Git, in the cluster; and if it is opened. */
  stage: 'laptop' | 'git' | 'cluster' | 'opened'
}
export type SealEvent = { type: 'seal' | 'read' | 'apply' | 'open' }

export const PLAIN = 'geo-7731'
export const SEALED = 'AgBy3i4OJSWK…'

export const SEAL: Machine<SealState, SealEvent> = {
  initial: { stage: 'laptop' },
  intro:
    'A map token exists on your laptop only. The public key can lock it; the private key never leaves the cluster.',
  next: () => null,
  step(s, { type }) {
    if (type === 'seal' && s.stage === 'laptop')
      return {
        state: { stage: 'git' },
        note: 'kubeseal encrypts the token with the public key of the cluster. You commit the result, a SealedSecret. The readable file is not committed.',
      }
    if (type === 'read' && s.stage !== 'laptop')
      return {
        state: s,
        note: `Whoever reads the repository sees ${SEALED} and cannot turn it back. The public key only encrypts.`,
      }
    if (type === 'apply' && s.stage === 'git')
      return {
        state: { stage: 'cluster' },
        note: 'Argo CD applies the SealedSecret like any other resource. It is still encrypted, and Argo CD cannot read it.',
      }
    if (type === 'open' && s.stage === 'cluster')
      return {
        state: { stage: 'opened' },
        note: 'The Sealed Secrets controller decrypts it with its private key and creates a normal Secret. Only here is the token readable again.',
      }
    return null
  },
}

// ---------- 2. A value on its way from Vault to a file ----------

export interface FetchState {
  /** Version of the token in each place. */
  vault: number
  secret: number
  file: number
}
export type FetchEvent = { type: 'rotate' | 'refresh' | 'mount' }

export const token = (version: number) => `tok-${version}`

export const FETCH: Machine<FetchState, FetchEvent> = {
  initial: { vault: 1, secret: 1, file: 1 },
  intro:
    'geo-api reads its token from a mounted file. Rotate the token in Vault and follow the copies.',
  next: () => null,
  step(s, { type }) {
    if (type === 'rotate')
      return {
        state: { ...s, vault: s.vault + 1 },
        note: `Vault now holds ${token(s.vault + 1)}. The Secret in the cluster is a copy, and nobody has told it.`,
      }
    if (type === 'refresh') {
      const stale = s.secret !== s.vault
      return {
        state: { ...s, secret: s.vault },
        note: stale
          ? `refreshInterval is over. The operator reads Vault again and writes ${token(s.vault)} into the Secret. Git did not change, and Argo CD did nothing.`
          : 'refreshInterval is over. The operator reads Vault again and finds the same value.',
      }
    }
    if (s.file === s.secret) return null
    return {
      state: { ...s, file: s.secret },
      note: `After about a minute the kubelet updates the mounted file to ${token(s.secret)}, without a restart. The app must read the file again to notice.`,
    }
  },
}

// ---------- 3. A tag can move, a digest cannot ----------

export type Pin = 'tag' | 'digest'
export interface PullState {
  pin: Pin
  /** Number of the build the tag 2.4.0 points at. */
  tag: number
  /** The build each pod runs, and its node. */
  pods: readonly { node: number; build: number }[]
}
export type PullEvent = { type: 'push' | 'move' }

export const digest = (build: number) =>
  `sha256:${(((build + 5) * 0x9e3779b1) >>> 0).toString(16).padStart(8, '0').slice(0, 4)}…`

export const pullMachine = (pin: Pin): Machine<PullState, PullEvent> => ({
  initial: {
    pin,
    tag: 1,
    pods: [
      { node: 1, build: 1 },
      { node: 2, build: 1 },
    ],
  },
  intro:
    'Both pods run the build that was tested. Push the tag again, then let a pod move to a new node, which has to pull the image.',
  next: () => null,
  step(s, { type }) {
    if (type === 'push')
      return {
        state: { ...s, tag: s.tag + 1 },
        note: `Someone builds again and pushes with the same tag. The tag 2.4.0 now points at ${digest(s.tag + 1)}. Git has not changed, so Argo CD still says Synced.`,
      }
    const [first, second] = s.pods
    if (!first || !second) return null
    const build = s.pin === 'tag' ? s.tag : 1
    const node = second.node + 1
    const state = { ...s, pods: [second, { node, build }] }
    return {
      state,
      note: `node-${node} pulls ${s.pin === 'tag' ? 'by tag' : 'by digest'} and gets ${digest(build)}. ${
        second.build !== build
          ? 'The two pods now run different code, and nothing in Git shows it.'
          : build === 1
            ? 'It is the build that was tested.'
            : 'Both pods run the newer build now, and nobody approved it in Git.'
      }`,
    }
  },
})

// ---------- 4. Undo one commit, or go back in time ----------

export interface Settings {
  memory: string
  replicas: number
}
export interface Change {
  id: string
  message: string
  change: Partial<Settings>
}

const BEFORE: Settings = { memory: '512Mi', replicas: 2 }
export const LOG: readonly Change[] = [
  { id: 'e19b6a8', message: 'memory 64Mi', change: { memory: '64Mi' } },
  { id: '7d02f51', message: 'replicas 4', change: { replicas: 4 } },
]
const build = (changes: readonly Change[]): Settings =>
  changes.reduce((s, c) => ({ ...s, ...c.change }), BEFORE)

export type UndoWith = 'nothing' | 'revert' | 'rollback'

/** What Git holds and what the cluster runs, after undoing the memory change. */
export function undo(how: UndoWith) {
  const log =
    how === 'revert'
      ? [
          ...LOG,
          { id: '2ac94e0', message: 'Revert "memory 64Mi"', change: { memory: BEFORE.memory } },
        ]
      : LOG
  return { log, git: build(log), live: how === 'rollback' ? BEFORE : build(log) }
}

// ---------- 5. A deny window ----------

/** The slider counts hours from Friday 12:00 UTC. */
export const LAST_HOUR = 74
const WINDOW = { from: 6, hours: 64 }
export const blocked = (hour: number) => hour >= WINDOW.from && hour < WINDOW.from + WINDOW.hours

const DAYS = ['Fri', 'Sat', 'Sun', 'Mon']
export const dayTime = (hour: number) =>
  `${DAYS[Math.floor((12 + hour) / 24)]} ${String((12 + hour) % 24).padStart(2, '0')}:00`
