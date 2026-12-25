// A root Application syncs the platform's child Applications by sync wave (simplified from the
// public platform-infra repo). Argo CD applies one wave, waits until it is healthy, then moves
// on. Since Argo CD 1.8 an Application resource has no health of its own unless argocd-cm adds
// a health check for argoproj.io/Application: without it, the root sees each child as done as
// soon as it exists, and the waves no longer wait for the services inside.
export interface Settings {
  childHealth: boolean
  vaultUnsealed: boolean
}

export type Outcome = 'healthy' | 'waiting' | 'not started' | 'failing' | 'retrying'

export interface Wave {
  wave: string
  apps: string
  outcome: Outcome
  why: string
  line: number
}

export interface Run {
  waves: Wave[]
  healthy: number
  airflowStart: 'in order' | 'too early' | 'never'
}

export function code(s: Settings): string[] {
  return [
    '# argocd-cm',
    s.childHealth
      ? 'resource.customizations.health.argoproj.io_Application: <lua>'
      : '# no health check for argoproj.io/Application',
    '# apps/dev/*.yaml: argocd.argoproj.io/sync-wave',
    'namespaces.yaml          "-10"',
    'traefik.yaml, argo-cd    "0"',
    'vault.yaml               "5"   # sealed until vault-init',
    'external-secrets.yaml    "10"',
    'cnpg-cluster.yaml        "20"',
    'airflow.yaml             "60"  # PreSync hook: db migrate',
  ]
}

const WAVES = [
  { wave: '-10', apps: 'namespaces', line: 3 },
  { wave: '0', apps: 'traefik, argo-cd', line: 4 },
  { wave: '5', apps: 'vault', line: 5 },
  { wave: '10', apps: 'external-secrets', line: 6 },
  { wave: '20', apps: 'platform-pg', line: 7 },
  { wave: '60', apps: 'airflow', line: 8 },
] as const

export function run(s: Settings): Run {
  const waves: Wave[] = []
  let blocked = false
  for (const w of WAVES) {
    const early = w.wave === '-10' || w.wave === '0'
    if (s.childHealth) {
      if (blocked) {
        waves.push({
          ...w,
          outcome: 'not started',
          why: 'The root waits on wave 5, which never turns healthy',
        })
      } else if (w.wave === '5' && !s.vaultUnsealed) {
        blocked = true
        waves.push({
          ...w,
          outcome: 'waiting',
          why: 'Vault pods stay unready while sealed, so the wave stays Progressing until someone unseals it',
        })
      } else {
        waves.push({
          ...w,
          outcome: 'healthy',
          why:
            w.wave === '60'
              ? 'The PreSync migration runs against a ready database, then Airflow starts'
              : 'Every child app in this wave is Healthy, so the next wave starts',
        })
      }
      continue
    }
    // Without a health check for child Applications, the root applies every wave back to back.
    if (early) {
      waves.push({
        ...w,
        outcome: 'healthy',
        why: 'Created; the root moves on without waiting for health',
      })
    } else if (w.wave === '5') {
      waves.push({
        ...w,
        outcome: s.vaultUnsealed ? 'healthy' : 'waiting',
        why: s.vaultUnsealed
          ? 'Vault comes up, but nobody waited for it'
          : 'Still sealed, but the root counts the child app as done once it exists',
      })
    } else if (!s.vaultUnsealed && w.wave !== '10') {
      waves.push({
        ...w,
        outcome: 'failing',
        why: 'Its Secrets come from Vault through External Secrets and never appear, so pods cannot start',
      })
    } else if (w.wave === '60') {
      waves.push({
        ...w,
        outcome: 'retrying',
        why: 'The PreSync migration ran while Postgres was still starting and failed; the sync retries with backoff',
      })
    } else {
      waves.push({
        ...w,
        outcome: s.vaultUnsealed ? 'healthy' : 'failing',
        why: s.vaultUnsealed
          ? 'Applied seconds after the wave before it, ready a little later'
          : 'Its SecretStore cannot log in to a sealed Vault',
      })
    }
  }
  return {
    waves,
    healthy: waves.filter((w) => w.outcome === 'healthy').length,
    airflowStart: !s.vaultUnsealed ? 'never' : s.childHealth ? 'in order' : 'too early',
  }
}
