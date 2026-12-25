// Small models for the Learn steps of op5-gitops/05. Sources:
// https://argo-cd.readthedocs.io/en/stable/operator-manual/cluster-bootstrapping/ (app of apps),
// .../user-guide/app_deletion/ (the finalizer), .../user-guide/sync-waves/ (order and hooks),
// .../user-guide/selective_sync/ (hooks do not run), and the source at v3.6.7:
// gitops-engine/pkg/sync/sync_tasks.go (phase, wave, kind, name; kindOrder),
// controller/appcontroller.go autoSync() and controller/sync.go: a self-heal lists only the
// resources that differ, and a sync of listed resources skips all hooks. (One sentence in the
// sync-waves page says that a self-heal runs hooks; the code, and the maintainers in
// https://github.com/argoproj/argo-cd/pull/26044 , say it does not.)
// App names and times are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. The root creates and removes child apps ----------

export interface RootState {
  /** redis.yaml is in the folder apps/dev. */
  file: boolean
  app: 'none' | 'active' | 'deleting'
  /** The Deployment and Service of redis exist. */
  objects: boolean
}
export type RootEvent = { type: 'git' | 'root' | 'child' }

export const ROOT: Machine<RootState, RootEvent> = {
  initial: { file: true, app: 'active', objects: true },
  intro:
    'The folder apps/dev holds one file per app. Remove redis.yaml, then follow it down to the pods.',
  next: () => null,
  step(s, { type }) {
    if (type === 'git')
      return {
        state: { ...s, file: !s.file },
        note: s.file
          ? 'A pull request deletes redis.yaml from apps/dev. In the cluster nothing has changed yet.'
          : 'A pull request adds redis.yaml to apps/dev. The root itself is not edited.',
      }
    if (type === 'root') {
      if (s.file && s.app === 'none')
        return {
          state: { ...s, app: 'active' },
          note: 'The root syncs its folder and creates the Application redis. That is all the root does: it makes Applications, no pods.',
        }
      if (!s.file && s.app === 'active')
        return {
          state: { ...s, app: 'deleting' },
          note: 'The root has prune on, so it deletes the Application redis. A finalizer on it says: first delete what this app created.',
        }
      return null
    }
    if (s.app === 'active' && !s.objects)
      return {
        state: { ...s, objects: true },
        note: 'The child app redis syncs its own source and creates the Deployment and the Service.',
      }
    if (s.app === 'deleting')
      return {
        state: { ...s, app: 'none', objects: false },
        note: 'Argo CD deletes the objects of redis, then the Application goes. Without the finalizer, the pods would stay behind.',
      }
    return null
  },
}

// ---------- 2. Phase, wave, kind, name ----------

export interface Item {
  phase: 'PreSync' | 'Sync'
  wave: number
  kind: string
  name: string
}

/** Part of kindOrder: earlier kinds are applied first. */
const KINDS = ['Namespace', 'ConfigMap', 'Service', 'Deployment', 'StatefulSet', 'Job']

export const inOrder = (items: readonly Item[]): Item[] =>
  [...items].sort(
    (a, b) =>
      Number(a.phase === 'Sync') - Number(b.phase === 'Sync') ||
      a.wave - b.wave ||
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      a.name.localeCompare(b.name),
  )

export const trino = (wave: number): Item[] => [
  { phase: 'Sync', wave, kind: 'Deployment', name: 'trino-worker' },
  { phase: 'Sync', wave: 0, kind: 'Deployment', name: 'trino-coordinator' },
  { phase: 'Sync', wave: 0, kind: 'Service', name: 'trino' },
  { phase: 'Sync', wave: 0, kind: 'ConfigMap', name: 'trino-config' },
  { phase: 'PreSync', wave: 3, kind: 'Job', name: 'check-config' },
]

// ---------- 3. What the root sees of a child ----------

export type ChildHealth = 'Progressing' | 'Healthy' | 'Degraded'

export function rootSees(check: boolean, child: ChildHealth) {
  if (!check)
    return {
      sees: 'no health at all',
      next: 'starts at once' as const,
      why: `The root only knows that the Application exists. That the child is ${child} does not matter.`,
    }
  if (child === 'Healthy')
    return {
      sees: child,
      next: 'starts' as const,
      why: 'The check copies status.health of the child. Healthy lets the next wave start.',
    }
  if (child === 'Progressing')
    return {
      sees: child,
      next: 'waits' as const,
      why: 'The check copies status.health of the child. While it is Progressing, the next wave waits.',
    }
  return {
    sees: child,
    next: 'does not start' as const,
    why: 'Degraded fails the sync of the root. The waves after it are not applied in this sync.',
  }
}

// ---------- 4. When hooks run ----------

export type PhaseResult = 'not yet' | 'ran' | 'failed' | 'not started' | 'skipped'
export interface HookState {
  pre: number
  post: number
  phases: readonly [PhaseResult, PhaseResult, PhaseResult]
}
export type HookEvent = { type: 'commit' | 'heal' | 'fail' }

export const HOOKS: Machine<HookState, HookEvent> = {
  initial: { pre: 0, post: 0, phases: ['not yet', 'not yet', 'not yet'] },
  intro:
    'The app dq-api has a PreSync Job and a PostSync Job. Start a sync and see which Jobs run.',
  next: () => null,
  step(s, { type }) {
    if (type === 'commit')
      return {
        state: { pre: s.pre + 1, post: s.post + 1, phases: ['ran', 'ran', 'ran'] },
        note: 'A full sync: the PreSync Job succeeds, the resources are applied and become healthy, then the PostSync Job runs. The next commit does all of this again, even if it changes one label.',
      }
    if (type === 'heal' && s.phases[0] === 'failed') return null
    if (type === 'fail')
      return {
        state: { ...s, pre: s.pre + 1, phases: ['failed', 'not started', 'not started'] },
        note: 'The PreSync Job fails, so the sync stops there. The Deployment is not touched, and the old version keeps serving. Argo CD tries this commit a few more times. Self-heal does not start after a failed sync.',
      }
    return {
      state: { ...s, phases: ['skipped', 'ran', 'skipped'] },
      note: 'Someone edited the live Deployment. Self-heal applies only the resource that differs, and such a partial sync runs no hooks.',
    }
  },
}

// ---------- 5. Retry with backoff ----------

const RETRY = { limit: 10, duration: 30, factor: 2, max: 300 }

/**
 * Seconds after the start of the first try and of each retry; a try itself takes no time here.
 * The wait is duration * factor^retryCount (NextRetryAt in pkg/apis/application/v1alpha1/types.go),
 * and processRequestedAppOperation() raises retryCount before it waits, so the first wait is
 * already duration * factor. The defaults (5 s, factor 2, 5 retries) add up to 310 s.
 */
export const TRIES: readonly number[] = Array.from({ length: RETRY.limit }).reduce<number[]>(
  (times, _, i) => [
    ...times,
    (times.at(-1) ?? 0) + Math.min(RETRY.max, RETRY.duration * RETRY.factor ** (i + 1)),
  ],
  [0],
)

/** Which try finds the dependency ready; null when the retries are used up first. */
export function firstSuccess(readyAt: number): { tries: number; at: number } | null {
  const i = TRIES.findIndex((t) => t >= readyAt)
  return i < 0 ? null : { tries: i + 1, at: TRIES[i] ?? 0 }
}
export const minutes = (s: number) => `${s / 60} min`
