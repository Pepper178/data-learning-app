// `make up` in the Compose edition: postgres, polaris, polaris-init, starrocks-init and
// airflow-scheduler, each started by Compose when its depends_on condition is met. Checked against
// https://docs.docker.com/compose/how-tos/startup-order/ and
// https://github.com/compose-spec/compose-spec/blob/main/05-services.md#depends_on.
//
// Simplified on purpose:
// - Only the chain around the catalog is drawn. Example times: Postgres is ready after 5 s,
//   Polaris after 30 s, each init job runs 2 s, and the scheduler starts in 5 s.
// - Polaris has a restart policy, so a crashed container starts again at once.
// - The catalog's data is on a volume, which `make down` keeps.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export type Condition = 'service_started' | 'service_healthy'
export interface Setup {
  condition: Condition
  idempotent: boolean
}
export const SERVICES = [
  'postgres',
  'polaris',
  'polaris-init',
  'starrocks-init',
  'airflow-scheduler',
] as const
export type Service = (typeof SERVICES)[number]
/** `busy`: started, not ready or not finished. `up`: ready. `done`, `failed`: exited 0 or 1. */
export type Status = 'absent' | 'waiting' | 'busy' | 'up' | 'done' | 'failed' | 'never'
export interface Container {
  status: Status
  /** When the current start or job ends. */
  until: number | null
}
export interface StartState {
  t: number
  all: Record<Service, Container>
  /** Catalog `warehouse` exists on Polaris's volume. */
  catalog: boolean
  /** The current or last `make up`. */
  command: 'none' | 'running' | 'exit 0' | 'exit 1'
  ups: number
  crashes: number
  /** What the last failed job printed. */
  error: string | null
}
export type StartEvent = { type: 'up' } | { type: 'tick' } | { type: 'crash' } | { type: 'down' }

const SECONDS: Record<Service, number> = {
  postgres: 5,
  polaris: 30,
  'polaris-init': 2,
  'starrocks-init': 2,
  'airflow-scheduler': 5,
}
const NONE: Container = { status: 'absent', until: null }
const JOBS: readonly Service[] = ['polaris-init', 'starrocks-init']
const REFUSED = 'connection refused'
const EXISTS = 'catalog warehouse already exists'

const started = (c: Container) => c.status === 'busy' || c.status === 'up'

/** Is the depends_on condition of this service met? */
export function met(setup: Setup, s: StartState, service: Service): boolean {
  switch (service) {
    case 'postgres':
      return true
    case 'polaris':
      return s.all.postgres.status === 'up'
    case 'polaris-init':
      return setup.condition === 'service_started'
        ? started(s.all.polaris)
        : s.all.polaris.status === 'up'
    case 'starrocks-init':
      return s.all['polaris-init'].status === 'done'
    case 'airflow-scheduler':
      return s.all['starrocks-init'].status === 'done'
  }
}
/** What this service waits for, in the words of its depends_on. */
export function waitsFor(setup: Setup, service: Service): string {
  if (service === 'polaris') return 'postgres to be healthy'
  if (service === 'polaris-init')
    return setup.condition === 'service_started' ? 'polaris to start' : 'polaris to be healthy'
  if (service === 'starrocks-init') return 'polaris-init to exit 0'
  return 'starrocks-init to exit 0'
}

/** The next thing that happens without anybody acting. */
function due(setup: Setup, s: StartState): Service | null {
  if (s.command === 'running') {
    const ready = SERVICES.find((x) => s.all[x].status === 'waiting' && met(setup, s, x))
    if (ready) return ready
  }
  return SERVICES.reduce<Service | null>((best, x) => {
    const until = s.all[x].until
    if (until === null) return best
    return best === null || until < (s.all[best].until ?? Infinity) ? x : best
  }, null)
}

function startup(setup: Setup): Machine<StartState, StartEvent> {
  const put = (s: StartState, x: Service, status: Status, until: number | null = null) => ({
    ...s,
    all: { ...s.all, [x]: { status, until } },
  })

  function finishJob(s: StartState, x: Service, error: string | null) {
    if (error === null) return put(s, x, 'done')
    const failed = { ...put(s, x, 'failed'), command: 'exit 1' as const, error }
    for (const later of SERVICES)
      if (failed.all[later].status === 'waiting')
        failed.all = { ...failed.all, [later]: { status: 'never', until: null } }
    return failed
  }

  function tick(s: StartState) {
    const x = due(setup, s)
    if (!x) return null
    const c = s.all[x]
    if (c.status === 'waiting') {
      const state = put(s, x, 'busy', s.t + SECONDS[x])
      if (x === 'polaris-init')
        return {
          state,
          note:
            s.all.polaris.status === 'up'
              ? 'Polaris answers its health check, so Compose starts polaris-init. It calls the catalog API.'
              : 'Polaris has started, and that is all service_started asks for. Compose starts polaris-init while Polaris is still loading.',
        }
      return {
        state,
        note:
          x === 'polaris'
            ? 'Postgres is healthy, so Compose starts Polaris. The process runs at once, but it needs 30 seconds before it answers.'
            : `The job before it has exited 0, so Compose starts ${x}.`,
      }
    }
    const now = { ...s, t: c.until ?? s.t }
    if (x === 'polaris-init') {
      const error =
        now.all.polaris.status !== 'up' ? REFUSED : now.catalog && !setup.idempotent ? EXISTS : null
      return {
        state: { ...finishJob(now, x, error), catalog: now.catalog || error === null },
        note:
          error === REFUSED
            ? 'polaris-init: connection refused. The job exits 1, so everything that waits for it never starts, and make up fails.'
            : error === EXISTS
              ? 'polaris-init: the catalog already exists. The job treats that as an error and exits 1, although nothing is wrong. What comes after it does not run.'
              : now.catalog
                ? 'polaris-init finds the catalog, has nothing to create and exits 0.'
                : 'polaris-init creates the catalog and exits 0.',
      }
    }
    if (x === 'starrocks-init') {
      const after = finishJob(now, x, null)
      // The scheduler may still run from the first `make up`.
      const finished = after.all['airflow-scheduler'].status === 'up'
      return {
        state: { ...after, command: finished ? ('exit 0' as const) : after.command },
        note: `starrocks-init connects StarRocks to the catalog and exits 0.${finished ? ' Everything else already runs: make up is done.' : ''}`,
      }
    }
    const state = put(now, x, 'up')
    if (x === 'airflow-scheduler')
      return {
        state: { ...state, command: 'exit 0' as const },
        note: 'The scheduler runs. make up is done, and the platform is ready.',
      }
    return {
      state,
      note:
        x === 'postgres'
          ? 'Postgres answers its health check: healthy.'
          : now.command === 'exit 1'
            ? 'Polaris is ready now: healthy. But make up has already given up, and nothing starts the rest.'
            : now.command === 'exit 0'
              ? 'Polaris answers again. Clients that kept retrying work again, without a restart.'
              : 'Polaris answers its health check: healthy.',
    }
  }

  return {
    initial: {
      t: 0,
      all: {
        postgres: NONE,
        polaris: NONE,
        'polaris-init': NONE,
        'starrocks-init': NONE,
        'airflow-scheduler': NONE,
      },
      catalog: false,
      command: 'none',
      ups: 0,
      crashes: 0,
      error: null,
    },
    intro:
      'Nothing runs yet. Press Forward to run make up and follow the containers one event at a time.',
    step(s, e) {
      switch (e.type) {
        case 'up': {
          if (s.command === 'running' || s.ups >= 4) return null
          const all = { ...s.all }
          for (const x of SERVICES)
            if (JOBS.includes(x) || !started(all[x])) all[x] = { status: 'waiting', until: null }
          const again = s.ups > 0
          const running = SERVICES.filter((x) => started(all[x]))
          return {
            state: { ...s, all, command: 'running', ups: s.ups + 1, error: null },
            note: again
              ? `make up runs again. ${running.length > 0 ? `${running.join(', ')} ${running.length === 1 ? 'keeps' : 'keep'} running, and` : 'The containers are new, but the volumes are not, and'} the init jobs run once more.`
              : 'make up creates the containers. Each one waits for the condition in its depends_on.',
          }
        }
        case 'tick':
          return tick(s)
        case 'crash': {
          if (!started(s.all.polaris) || s.crashes >= 2) return null
          return {
            state: { ...put(s, 'polaris', 'busy', s.t + SECONDS.polaris), crashes: s.crashes + 1 },
            note:
              s.command === 'exit 0'
                ? 'Polaris crashes and its container starts again. depends_on does nothing now: it orders make up only. For 30 seconds every client has to retry.'
                : 'Polaris crashes and its container starts again. It needs another 30 seconds before it answers.',
          }
        }
        case 'down':
          if (s.command === 'running' || s.command === 'none') return null
          return {
            state: {
              ...s,
              all: {
                postgres: NONE,
                polaris: NONE,
                'polaris-init': NONE,
                'starrocks-init': NONE,
                'airflow-scheduler': NONE,
              },
              command: 'none',
              error: null,
            },
            note: `make down removes the containers. The volumes stay${s.catalog ? ', so the catalog still exists' : ''}.`,
          }
      }
    },
    next(s) {
      if (due(setup, s)) return { type: 'tick' }
      return s.ups < 2 && s.command !== 'running' ? { type: 'up' } : null
    },
  }
}

const OPTIONS = ['exit 0', `exit 1: ${REFUSED}`, 'exit 1: already exists']

function ask(setup: Setup, s: StartState): Ask | null {
  const job = s.all['polaris-init']
  if (job.status !== 'busy') return null
  // Polaris can only become ready in time if its timer ends first.
  const ready =
    s.all.polaris.status === 'up' || (s.all.polaris.until ?? Infinity) <= (job.until ?? 0)
  const exists = s.catalog && !setup.idempotent
  return {
    text: 'polaris-init runs now. How does it end?',
    options: OPTIONS,
    answer: (!ready ? OPTIONS[1] : exists ? OPTIONS[2] : OPTIONS[0]) ?? '',
    why: !ready
      ? 'Started is not ready: the process runs, but nobody listens on its port yet.'
      : exists
        ? 'The catalog is still there from the first run, and this job does not check before it creates.'
        : 'Polaris answers, and the job either creates the catalog or finds it.',
  }
}

export function machine(setup: Setup) {
  const m = startup(setup)
  return predictOnce(m, {
    ask: (s) => ask(setup, s),
    decides: (e, s) => {
      const after = m.step(s, e)?.state.all['polaris-init'].status
      return after === 'done' || after === 'failed'
    },
    place: 'containers',
  })
}

export function code(s: Setup): string[] {
  return [
    'polaris:',
    '  healthcheck:',
    '    test: curl -fsS',
    '     127.0.0.1:8182/q/health/ready',
    'polaris-init:',
    '  depends_on:',
    '    polaris:',
    `      condition: ${s.condition}`,
    s.idempotent ? '  # creates the catalog if missing' : '  # creates the catalog, or fails',
    'starrocks-init:',
    '  # after polaris-init:',
    ' # service_completed_successfully',
    'airflow-scheduler:',
    '  # the same, for starrocks-init',
  ]
}

export function currentLines(s: StartState): number[] {
  const { all } = s
  if (all['polaris-init'].status === 'busy' || all['polaris-init'].status === 'failed')
    return [7, 8]
  if (all.polaris.status === 'busy') return [3]
  if (all['starrocks-init'].status === 'busy') return [11]
  if (all['airflow-scheduler'].status === 'busy') return [13]
  return []
}
