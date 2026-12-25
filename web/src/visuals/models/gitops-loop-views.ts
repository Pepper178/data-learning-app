// Small models for the Learn steps of op5-gitops/02. Sources: https://opengitops.dev (the four
// principles), https://argo-cd.readthedocs.io/en/stable/user-guide/ (resource_tracking,
// tool_detection, auto_sync, sync-options#no-prune-resources), and the health of a Deployment in
// https://github.com/argoproj/argo-cd/blob/v3.6.7/gitops-engine/pkg/health/health_deployment.go
// Names, levels and times are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. The agent's loop ----------

export interface LoopState {
  /** The log level in every commit on main, oldest first. */
  commits: readonly string[]
  live: string
  /** How many commits the agent has pulled. */
  pulled: number
}
export type LoopEvent = { type: 'merge' | 'edit' | 'loop' }

export const wanted = (s: LoopState) => s.commits.at(-1) ?? ''

export const LOOP: Machine<LoopState, LoopEvent> = {
  initial: { commits: ['info'], live: 'info', pulled: 1 },
  intro: 'Git and the cluster agree. Change one of them, then let the agent look again.',
  next: () => null,
  step(s, { type }) {
    if (type === 'merge') {
      const level = wanted(s) === 'info' ? 'warn' : 'info'
      return {
        state: { ...s, commits: [...s.commits, level] },
        note: `Declarative and versioned: commit ${s.commits.length + 1} describes the wanted level, ${level}. The older commits stay. Nobody touches the cluster.`,
      }
    }
    if (type === 'edit') {
      if (s.live === 'debug') return null
      return {
        state: { ...s, live: 'debug' },
        note: 'Someone sets the level to debug in the cluster. Git still describes something else: this is drift.',
      }
    }
    const isNew = s.pulled !== s.commits.length
    const differs = s.live !== wanted(s)
    return {
      state: { ...s, pulled: s.commits.length, live: wanted(s) },
      note: `${isNew ? 'Pulled: the agent fetches the new commit itself. ' : ''}${
        differs
          ? `Reconciled: the live level was ${s.live}, Git says ${wanted(s)}, and the agent corrects the cluster.`
          : `The live level is ${s.live}, as in Git, so there is nothing to correct.${isNew ? '' : ' The agent keeps looking anyway.'}`
      }`,
    }
  },
}

// ---------- 2. From a folder to live objects ----------

export type Folder = 'plain' | 'kustomize' | 'helm'

export const FOLDERS: Record<Folder, { files: string; tool: string; lines: readonly string[] }> = {
  plain: {
    files: 'deployment.yaml, service.yaml',
    tool: 'plain YAML: the files are used as they are',
    lines: ['# geo-api/*.yaml, read as is'],
  },
  kustomize: {
    files: 'kustomization.yaml, deployment.yaml, service.yaml',
    tool: 'Kustomize, because of kustomization.yaml',
    lines: ['$ kustomize build geo-api'],
  },
  helm: {
    files: 'Chart.yaml, values.yaml, templates/',
    tool: 'Helm, because of Chart.yaml',
    lines: ['$ helm template geo-api .'],
  },
}

/** The object Argo CD applies, whatever tool rendered it. */
export const APPLIED = [
  'kind: Service',
  'name: geo-api',
  'namespace: geo',
  '# annotation',
  'argocd.argoproj.io/tracking-id:',
  '  geo-api:/Service:geo/geo-api',
] as const

// ---------- 3. Two statuses ----------

export interface Deployment {
  /** replicas in the live spec; null when the Deployment does not exist. */
  replicas: number | null
  /** Pods of the current template, and those of them that are ready. */
  updated: number
  available: number
  /** The rollout made no progress for progressDeadlineSeconds. */
  overdue?: boolean
}

export const GIT_REPLICAS = 3

export const syncOf = (d: Deployment) => (d.replicas === GIT_REPLICAS ? 'Synced' : 'OutOfSync')

export function healthOf(d: Deployment): 'Healthy' | 'Progressing' | 'Degraded' | 'Missing' {
  if (d.replicas === null) return 'Missing'
  if (d.overdue) return 'Degraded'
  return d.updated < d.replicas || d.available < d.updated ? 'Progressing' : 'Healthy'
}

export type Situation = 'fine' | 'scaled' | 'unready' | 'deleted'
export const SITUATIONS: Record<Situation, { label: string; live: Deployment; why: string }> = {
  fine: {
    label: 'A normal day',
    live: { replicas: 3, updated: 3, available: 3 },
    why: 'Git and cluster agree, and every pod is ready.',
  },
  scaled: {
    label: 'Scaled by hand',
    live: { replicas: 5, updated: 5, available: 5 },
    why: 'All five pods work, but Git asks for three. Healthy says nothing about Git.',
  },
  unready: {
    label: 'Pods lose their database',
    live: { replicas: 3, updated: 3, available: 0 },
    why: 'The Deployment is exactly what Git describes, but its pods are not ready. Synced says nothing about users.',
  },
  deleted: {
    label: 'Deployment deleted',
    live: { replicas: null, updated: 0, available: 0 },
    why: 'Git describes a Deployment that does not exist, so both answers are bad.',
  },
}

// ---------- 4. What each switch undoes ----------

export interface Switches {
  selfHeal: boolean
  prune: boolean
}

export interface Reaction {
  change: string
  undone: boolean
  what: string
}

/** What automated sync does with four changes, for these switches. */
export const reactions = ({ selfHeal, prune }: Switches): Reaction[] => [
  { change: 'New commit: memory limit 1Gi', undone: true, what: 'applied' },
  {
    change: 'kubectl set image on dq-api',
    undone: selfHeal,
    what: selfHeal ? 'undone in seconds' : 'stays until the next commit',
  },
  {
    change: 'Service dq-old removed from Git',
    undone: prune,
    what: prune ? 'deleted' : 'stays, needs pruning',
  },
  {
    change: 'PVC dq-data removed from Git, has Prune=false',
    undone: false,
    what: 'stays, protected',
  },
]

// ---------- 5. When Argo CD looks at Git ----------

export const POLL_S = 120
export const JITTER_S = 60

/** Seconds from a merge to the next look at Git, given the time since the last look. */
export const waitFor = (sinceLook: number) => ({
  least: POLL_S - sinceLook,
  most: POLL_S + JITTER_S - sinceLook,
})

/** Seconds after 09:00:00 as a clock time. */
export const clock = (s: number) =>
  `09:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
