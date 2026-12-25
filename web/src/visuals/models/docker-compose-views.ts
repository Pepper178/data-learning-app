// Small views for "Compose services, hardened". Facts:
// - depends_on conditions: https://docs.docker.com/reference/compose-file/services/#depends_on
// - no-new-privileges: https://docs.kernel.org/userspace-api/no_new_privs.html (execve no longer
//   gives what the file could give, such as the owner of a setuid program)
// - Traefik reads containers and their labels through the Docker API:
//   https://doc.traefik.io/traefik/providers/docker/
// - Docker API and a filtered proxy: https://docs.docker.com/reference/api/engine/ and
//   https://github.com/Tecnativa/docker-socket-proxy (POST=0 answers 403 to every change)
// - Compose secrets: https://docs.docker.com/compose/how-tos/use-secrets/
// - .trivyignore with exp:, over from the start of that day (UTC):
//   https://trivy.dev/docs/latest/configuration/filtering/ and pkg/result/ignore.go
// The CVE number, names, passwords and dates are example values.
import type { Machine } from '../kit/sim'

// ---------- 1. Start-up order ----------

export interface OrderState {
  postgres: 'starting' | 'healthy'
  migrate: 'waiting' | 'running' | 'done' | 'failed'
}
export type OrderEvent = { type: 'healthy' } | { type: 'exit'; code: 0 | 1 } | { type: 'retry' }
export const apiRuns = (s: OrderState) => s.migrate === 'done'

export const ORDER: Machine<OrderState, OrderEvent> = {
  initial: { postgres: 'starting', migrate: 'waiting' },
  intro:
    'docker compose up -d has started postgres. Each other service waits for the condition in its depends_on.',
  step(s, e) {
    switch (e.type) {
      case 'healthy':
        return s.postgres === 'healthy'
          ? null
          : {
              state: { postgres: 'healthy', migrate: 'running' },
              note: 'The health check of postgres passes: service_healthy. A process that runs would not be enough, it must also answer. Now api-migrate starts.',
            }
      case 'exit':
        if (s.migrate !== 'running') return null
        return e.code === 0
          ? {
              state: { ...s, migrate: 'done' },
              note: 'api-migrate is done and exits with 0: service_completed_successfully. The tables are ready, so api starts.',
            }
          : {
              state: { ...s, migrate: 'failed' },
              note: 'api-migrate exits with 1, so the condition is not met. api is not started, and the new code never meets the old tables.',
            }
      case 'retry':
        return s.migrate !== 'failed'
          ? null
          : {
              state: { ...s, migrate: 'running' },
              note: 'After the fix you run up -d again. postgres is still healthy, so api-migrate runs at once.',
            }
    }
  },
  next: () => null,
}

// ---------- 2. A setuid program ----------

export const APP_UID = 10001
/** The user a setuid program of root runs as. */
export const setuidRunsAs = (noNewPrivileges: boolean) => (noNewPrivileges ? APP_UID : 0)

// ---------- 3. The Docker API through a filter ----------

export type SocketAccess = 'socket' | 'proxy'
export const REQUESTS = [
  { method: 'GET', path: '/containers/json', does: 'find the containers and their labels' },
  { method: 'GET', path: '/containers/api/json', does: 'find the address of api' },
  {
    method: 'POST',
    path: '/containers/create',
    does: 'from an intruder: make a container with the disk of the host',
  },
] as const
export const allowed = (access: SocketAccess, method: 'GET' | 'POST') =>
  access === 'socket' || method === 'GET'

// ---------- 4. Who sees a password ----------

export type Passing = 'env' | 'file'
const PASSWORD = 'example-pw'
export const PASSING: Record<Passing, { yaml: readonly string[]; env: string }> = {
  env: {
    yaml: ['environment:', `  DB_PASSWORD: ${PASSWORD}`],
    env: `DB_PASSWORD=${PASSWORD}`,
  },
  file: {
    yaml: [
      'environment:',
      '  DB_PASSWORD_FILE: >-',
      '    /run/secrets/db_password',
      'secrets: [db_password]',
    ],
    env: 'DB_PASSWORD_FILE=/run/secrets/db_password',
  },
}
export const READERS = [
  'A crash report that prints the environment',
  'A program that the app starts, such as ffmpeg',
] as const
export const leaksPassword = (p: Passing) => PASSING[p].env.includes(PASSWORD)

// ---------- 5. An exception with an end ----------

export const EXPIRES = '2026-03-01'
const FIRST_DAY = '2026-02-15'
export const DAYS = 28
const DAY_MS = 86_400_000
export const dayOf = (n: number) =>
  new Date(Date.parse(FIRST_DAY) + n * DAY_MS).toISOString().slice(0, 10)
export const scanPasses = (day: string, exception: boolean) => exception && day < EXPIRES
