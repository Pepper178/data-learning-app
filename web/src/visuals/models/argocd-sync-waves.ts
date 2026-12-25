// A root Application creates the platform's child Applications wave by wave (simplified from the
// public platform-infra repo). Within one sync, Argo CD applies a wave and goes on when every
// resource in it is healthy: https://argo-cd.readthedocs.io/en/stable/user-guide/sync-waves/ .
// Since Argo CD 1.8 an Application resource has no health of its own unless argocd-cm adds a
// check: https://argo-cd.readthedocs.io/en/stable/operator-manual/health/#argocd-app . A
// resource without health counts as done as soon as it is applied (executeSyncPhase and
// setRunningPhase in gitops-engine/pkg/sync/sync_context.go, v3.6.7).
//
// Simplified on purpose:
// - Child apps become healthy one at a time, in the order they depend on each other.
// - A wave is created within seconds, a child app needs minutes. So without the health check
//   all waves are created before any slow app is ready, and Airflow migrates once too early.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce, type Asked, type PredictEvent } from './predict-once'

export const APPS = [
  { wave: '-10', name: 'namespaces', needs: null, missing: '' },
  { wave: '0', name: 'traefik', needs: null, missing: '' },
  { wave: '5', name: 'vault', needs: null, missing: 'sealed' },
  { wave: '10', name: 'external-secrets', needs: 'vault', missing: 'waits for Vault' },
  { wave: '20', name: 'platform-pg', needs: 'external-secrets', missing: 'waits for its Secret' },
  { wave: '60', name: 'airflow', needs: 'platform-pg', missing: 'waits for its database' },
] as const

type App = (typeof APPS)[number]
export type Name = App['name']
export type Status = 'absent' | 'starting' | 'healthy'

export interface State {
  /** argocd-cm has a health check for child Applications. */
  check: boolean
  sealed: boolean
  status: Record<Name, Status>
  failedMigrations: number
  /** Time has passed with nothing left to do. */
  waited: boolean
}

export type Event = { type: 'apply' | 'migrate' | 'ready' | 'wait' | 'unseal' }

export const start = (check: boolean): State => ({
  check,
  sealed: true,
  status: {
    namespaces: 'absent',
    traefik: 'absent',
    vault: 'absent',
    'external-secrets': 'absent',
    'platform-pg': 'absent',
    airflow: 'absent',
  },
  failedMigrations: 0,
  waited: false,
})

const isHealthy = (s: State, name: Name) => s.status[name] === 'healthy'
/** What the child app needs is there, so its pods can become ready. */
export const canStart = (s: State, app: App) =>
  app.name === 'vault' ? !s.sealed : app.needs === null || isHealthy(s, app.needs)

export const healthyCount = (s: State) => APPS.filter((a) => isHealthy(s, a.name)).length
const nextWave = (s: State) => APPS.find((a) => s.status[a.name] === 'absent')

/** The wave whose health the root waits for, if any. */
export const waitsFor = (s: State) =>
  s.check ? APPS.find((a) => s.status[a.name] === 'starting') : undefined

export function rootSays(s: State): string {
  const blocking = waitsFor(s)
  if (blocking) return `waits for wave ${blocking.wave}`
  if (!nextWave(s)) return 'sync done'
  return s.status.namespaces === 'absent' ? 'ready to sync' : 'syncing'
}

function step(s: State, { type }: Event): Outcome<State> | null {
  const set = (name: Name, status: Status): State => ({
    ...s,
    status: { ...s.status, [name]: status },
    waited: false,
  })
  switch (type) {
    case 'apply': {
      const app = nextWave(s)
      if (!app || waitsFor(s)) return null
      return {
        state: set(app.name, 'starting'),
        note: `The root creates the Application ${app.name}, wave ${app.wave}. The child app now syncs its own chart. ${
          s.check
            ? 'The root waits until it is Healthy.'
            : 'The root cannot see its health, so for the root this wave is done.'
        }`,
      }
    }
    case 'migrate':
      if (s.status.airflow !== 'starting' || isHealthy(s, 'platform-pg') || s.failedMigrations > 0)
        return null
      return {
        state: { ...s, failedMigrations: 1, waited: false },
        note: 'The PreSync hook of airflow migrates a database that is not there yet, and fails. The sync of the child app failed too. It will retry with backoff.',
      }
    case 'ready': {
      const app = APPS.find((a) => s.status[a.name] === 'starting' && canStart(s, a))
      if (!app) return null
      return {
        state: set(app.name, 'healthy'),
        note:
          app.name === 'airflow'
            ? `${s.failedMigrations > 0 ? 'A retry runs the migration again, and now the database answers.' : 'The PreSync migration finds a ready database.'} Then the scheduler starts, and airflow is Healthy.`
            : `The pods of ${app.name} are ready, and the child app is Healthy.${
                s.check && nextWave(s) ? ' The root sees that and may start the next wave.' : ''
              }`,
      }
    }
    case 'wait': {
      const moves: Event['type'][] = ['apply', 'migrate', 'ready']
      if (s.waited || s.status.vault === 'absent' || !s.sealed) return null
      if (moves.some((t) => step(s, { type: t }))) return null
      return {
        state: { ...s, waited: true },
        note: s.check
          ? 'Ten minutes pass. Vault is still sealed, so wave 5 is Progressing and the root goes no further. Nothing after it exists, so nothing after it can fail.'
          : 'Ten minutes pass. Every app exists, but external-secrets cannot log in to Vault. So Postgres has no password Secret, and Airflow has no database.',
      }
    }
    case 'unseal':
      if (!s.sealed || s.status.vault === 'absent') return null
      return {
        state: { ...s, sealed: false, waited: false },
        note: 'A person unseals Vault with the unseal keys. No wave and no retry can do this step. Its pods can now become ready.',
      }
  }
}

function next(s: State): Event | null {
  const order: Event['type'][] = ['apply', 'migrate', 'ready', 'wait', 'unseal']
  const type = order.find((t) => step(s, { type: t }) !== null)
  return type ? { type } : null
}

/** The last wave the root creates while Vault stays sealed. */
function lastWave(from: State): string {
  let s = from
  for (;;) {
    const out = step(s, { type: 'apply' }) ?? step(s, { type: 'ready' })
    if (!out) return APPS.filter((a) => s.status[a.name] !== 'absent').at(-1)?.wave ?? ''
    s = out.state
  }
}

export const waves = (check: boolean): Machine<Asked<State>, Event | PredictEvent> =>
  predictOnce(
    {
      initial: start(check),
      intro:
        'A new cluster. The root Application has six child apps in its folder, one per wave. Press Forward to sync it.',
      step,
      next,
    },
    {
      place: 'cluster',
      ask: (s) =>
        s.sealed && s.status.vault !== 'absent' && s.status.airflow === 'absent' && !s.waited
          ? {
              text: 'nobody unseals Vault yet. Which is the last wave the root creates?',
              options: ['wave 5', 'wave 20', 'wave 60'],
              answer: `wave ${lastWave(s)}`,
              why: s.check
                ? 'The next wave waits for the health of this one, and a sealed Vault is never ready.'
                : 'Without a health check for Applications, a child app counts as done once it exists.',
            }
          : null,
      decides: (e, s) =>
        s.check ? e.type === 'wait' : e.type === 'apply' && nextWave(s)?.name === 'airflow',
    },
  )

export const code = (s: State): string[] => [
  '# argocd-cm: health of child apps',
  s.check ? 'argoproj.io_Application: <lua>' : '# (no check)',
  '# apps/dev, sync-wave of each file',
  ...APPS.map((a) => `${`${a.name}.yaml`.padEnd(23)}"${a.wave}"`),
]
export const lineOf = (name: Name) => 3 + APPS.findIndex((a) => a.name === name)
