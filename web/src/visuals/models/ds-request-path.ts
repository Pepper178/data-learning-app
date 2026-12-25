// Three requests on the platform, call by call. Each service waits for the answer of the one it
// called, so the request holds a stack of services, and a stopped service breaks it only when it
// is called or is already holding a call. Checked against platform-compose (compose.yml,
// routes.yml), https://docs.starrocks.io/docs/data_source/catalog/iceberg/iceberg_catalog/ and
// https://polaris.apache.org/ (Polaris keeps its own metadata in a database, here Postgres).
//
// Simplified on purpose:
// - Every cache is cold. A warm cache can answer some calls without Polaris or Silo.
// - StarRocks also reads Iceberg metadata files from Silo while it plans; that call is not shown.
// - Nobody retries. In Airflow a failed task usually has retries.
import type { Machine } from '../kit/sim'
import { predictOnce, type Ask } from './predict-once'

export type Service =
  | 'traefik'
  | 'airflow-api-server'
  | 'airflow-scheduler'
  | 'metabase'
  | 'starrocks-fe'
  | 'starrocks-cn'
  | 'polaris'
  | 'postgres'
  | 'silo'
export type Kind = 'dashboard' | 'airflow' | 'dbt'

export const LAYERS: readonly { name: string; services: readonly Service[] }[] = [
  { name: 'Entry', services: ['traefik'] },
  { name: 'Apps', services: ['metabase', 'airflow-api-server', 'airflow-scheduler'] },
  { name: 'Query engine', services: ['starrocks-fe', 'starrocks-cn'] },
  { name: 'Catalog', services: ['polaris'] },
  { name: 'Storage', services: ['postgres', 'silo'] },
]
/** The services a learner can stop: the ones that more than one request may need. */
export const STOPPABLE = ['traefik', 'starrocks-fe', 'polaris', 'postgres', 'silo'] as const
export type Stoppable = (typeof STOPPABLE)[number]

interface Call {
  /** The services that hold the request, first to last. The last one works, the others wait. */
  stack: readonly Service[]
  note: string
  lines: readonly number[]
}

export const CODE = [
  '# routes.yml, shortened',
  'metabase:',
  '  rule: PathPrefix(`/metabase`)',
  'airflow:',
  '  rule: PathPrefix(`/airflow`)',
  '# compose.yml',
  'MB_DB_HOST: postgres',
  'DBT_STARROCKS_HOST: starrocks-fe',
  "# Airflow's own database",
  'SQL_ALCHEMY_CONN: …@postgres:5432',
  '-- the catalog in StarRocks',
  '"iceberg.catalog.uri" =',
  '  "http://polaris:8181/…",',
  '"aws.s3.endpoint" =',
  '  "http://silo:9000"',
] as const

export const REQUESTS: Record<
  Kind,
  { from: string; label: string; calls: readonly Call[]; answer: string }
> = {
  dashboard: {
    from: 'a browser',
    label: 'dashboard',
    calls: [
      {
        stack: ['traefik'],
        note: 'The browser asks for /metabase. Only Traefik listens for browsers.',
        lines: [1, 2],
      },
      {
        stack: ['traefik', 'metabase'],
        note: 'The path matches the metabase route, so Traefik calls Metabase and waits.',
        lines: [1, 2],
      },
      {
        stack: ['traefik', 'metabase', 'postgres'],
        note: 'Metabase reads the definition of the dashboard from its own database.',
        lines: [6],
      },
      {
        stack: ['traefik', 'metabase', 'starrocks-fe'],
        note: 'Postgres has answered. Metabase sends the SQL to the FE, which plans the query.',
        lines: [],
      },
      {
        stack: ['traefik', 'metabase', 'starrocks-fe', 'polaris'],
        note: 'The FE asks Polaris which metadata file of the table is current.',
        lines: [11, 12],
      },
      {
        stack: ['traefik', 'metabase', 'starrocks-fe', 'polaris', 'postgres'],
        note: 'Polaris looks it up in its own database. Five services now hold this one request.',
        lines: [],
      },
      {
        stack: ['traefik', 'metabase', 'starrocks-fe', 'starrocks-cn'],
        note: 'The plan is ready, and the FE hands the work to a CN.',
        lines: [],
      },
      {
        stack: ['traefik', 'metabase', 'starrocks-fe', 'starrocks-cn', 'silo'],
        note: 'The CN reads the data files from Silo.',
        lines: [13, 14],
      },
    ],
    answer: 'The rows go back through every waiting service, and the browser draws the dashboard.',
  },
  airflow: {
    from: 'a browser',
    label: 'Airflow UI',
    calls: [
      {
        stack: ['traefik'],
        note: 'The browser asks for /airflow. Only Traefik listens for browsers.',
        lines: [3, 4],
      },
      {
        stack: ['traefik', 'airflow-api-server'],
        note: 'The path matches the airflow route, so Traefik calls the API server and waits.',
        lines: [3, 4],
      },
      {
        stack: ['traefik', 'airflow-api-server', 'postgres'],
        note: 'The API server reads the DAG runs from the Airflow database.',
        lines: [9],
      },
    ],
    answer:
      'The list of DAG runs goes back, and the browser shows the Airflow UI. No table file was needed.',
  },
  dbt: {
    from: 'the schedule, 02:00',
    label: 'dbt model',
    calls: [
      {
        stack: ['airflow-scheduler'],
        note: 'It is time for the nightly run. No browser is involved, so Traefik is not either.',
        lines: [],
      },
      {
        stack: ['airflow-scheduler', 'postgres'],
        note: 'The scheduler records the new DAG run in the Airflow database.',
        lines: [9],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe'],
        note: 'The dbt task starts and sends the SQL of a model to the FE.',
        lines: [7],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'polaris'],
        note: 'The FE asks Polaris for the current metadata files.',
        lines: [11, 12],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'polaris', 'postgres'],
        note: 'Polaris looks them up in its own database.',
        lines: [],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'starrocks-cn'],
        note: 'The FE hands the work to a CN.',
        lines: [],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'starrocks-cn', 'silo'],
        note: 'The CN reads the source files and writes new ones to Silo.',
        lines: [13, 14],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'polaris'],
        note: 'All files are written. The FE asks Polaris to commit the new version of the table.',
        lines: [11, 12],
      },
      {
        stack: ['airflow-scheduler', 'starrocks-fe', 'polaris', 'postgres'],
        note: 'Polaris stores the new pointer in its database. Only now does the table change.',
        lines: [],
      },
    ],
    answer: 'StarRocks reports success to the dbt task, and the model is built.',
  },
}

export interface RequestState {
  down: readonly Stoppable[]
  req: {
    kind: Kind
    /** Index of the current call; -1 before the first. */
    at: number
    status: 'running' | 'works' | 'fails'
    /** The service that broke it. */
    culprit: Service | null
    /** False when a service was started or stopped on the way. */
    clean: boolean
  } | null
  /** Results with exactly these services stopped. */
  seen: Partial<Record<Kind, 'works' | 'fails'>>
}
export type RequestEvent =
  { type: 'send'; kind: Kind } | { type: 'call' } | { type: 'toggle'; service: Stoppable }

const isDown = (s: RequestState, x: Service) => (s.down as readonly Service[]).includes(x)
export const holders = (s: RequestState): readonly Service[] =>
  s.req?.status === 'running' ? (REQUESTS[s.req.kind].calls[s.req.at]?.stack ?? []) : []

const base: Machine<RequestState, RequestEvent> = {
  initial: { down: [], req: null, seen: {} },
  intro:
    'All services run. Press Forward to load a dashboard and watch which services hold the request, or send another request yourself.',
  step(s, e) {
    if (e.type === 'toggle') {
      const starts = isDown(s, e.service)
      const down = starts
        ? s.down.filter((x) => x !== e.service)
        : STOPPABLE.filter((x) => x === e.service || isDown(s, x))
      const next = { ...s, down, seen: {} }
      if (starts)
        return {
          state: { ...next, req: s.req && { ...s.req, clean: false } },
          note: `${e.service} runs again. A request that already failed does not come back: somebody has to send it again.`,
        }
      if (!holders(s).includes(e.service))
        return {
          state: { ...next, req: s.req && { ...s.req, clean: false } },
          note: `${e.service} stops. ${s.req?.status === 'running' ? 'It holds no part of this request right now, so the request goes on.' : 'The other processes keep running, and nobody has noticed yet.'}`,
        }
      return {
        state: {
          ...next,
          req: s.req && { ...s.req, status: 'fails', culprit: e.service, clean: false },
        },
        note: `${e.service} stops while it holds the request. Its connections break, and the whole request fails.`,
      }
    }
    const running = s.req?.status === 'running'
    if (e.type === 'send') {
      if (running) return null
      return {
        state: {
          ...s,
          req: { kind: e.kind, at: -1, status: 'running', culprit: null, clean: true },
        },
        note: `New request: ${REQUESTS[e.kind].label}, from ${REQUESTS[e.kind].from}.`,
      }
    }
    if (!s.req || !running) return null
    const { calls, answer } = REQUESTS[s.req.kind]
    const at = s.req.at + 1
    const call = calls[at]
    if (!call)
      return {
        state: {
          ...s,
          req: { ...s.req, at, status: 'works' },
          seen: s.req.clean ? { ...s.seen, [s.req.kind]: 'works' } : s.seen,
        },
        note: answer,
      }
    const to = call.stack.at(-1)
    const caller = call.stack.at(-2)
    if (to && isDown(s, to))
      return {
        state: {
          ...s,
          req: { ...s.req, at, status: 'fails', culprit: to },
          seen: { ...s.seen, [s.req.kind]: 'fails' },
        },
        note: caller
          ? `${caller} cannot connect to ${to}. It gives up, and the error goes back through every service that was waiting.`
          : `Nothing answers: ${to} is stopped. The request never gets into the platform.`,
      }
    return { state: { ...s, req: { ...s.req, at } }, note: call.note }
  },
  next(s) {
    if (s.req?.status === 'running') return { type: 'call' }
    if (!s.seen.dashboard) return { type: 'send', kind: 'dashboard' }
    if (s.down.length === 0) return { type: 'toggle', service: 'silo' }
    return s.seen.airflow ? null : { type: 'send', kind: 'airflow' }
  },
}

/** How the running request ends if nothing else changes. */
function ending(s: RequestState): RequestState {
  let now = s
  while (now.req?.status === 'running') {
    const out = base.step(now, { type: 'call' })
    if (!out) break
    now = out.state
  }
  return now
}

const ask = (s: RequestState): Ask | null => {
  if (s.req?.status !== 'running' || s.down.length === 0) return null
  const end = ending(s).req
  const works = end?.status === 'works'
  return {
    text: `${s.down.join(' and ')} ${s.down.length === 1 ? 'is' : 'are'} stopped. How will this request end?`,
    options: ['It works', 'It fails'],
    answer: works ? 'It works' : 'It fails',
    why: works
      ? 'The rest of this request never calls a stopped service.'
      : `Sooner or later it has to call ${end?.culprit}.`,
  }
}

export const MACHINE = predictOnce(base, {
  ask,
  decides: (e, s) => e.type === 'call' && base.step(s, e)?.state.req?.status !== 'running',
  place: 'platform',
})

export const currentLines = (s: RequestState): readonly number[] =>
  s.req && s.req.status !== 'works' ? (REQUESTS[s.req.kind].calls[s.req.at]?.lines ?? []) : []
