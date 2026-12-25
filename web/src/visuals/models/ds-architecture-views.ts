// Small views for "One platform, many processes". Checked against platform-compose (service
// names, routes, buckets), https://airflow.apache.org/docs/apache-airflow/stable/database-erd-ref.html
// (table dag_run), https://iceberg.apache.org/spec/ (metadata-location in the REST catalog),
// https://docs.starrocks.io/docs/sql-reference/sql-statements/cluster-management/nodes_processes/SHOW_COMPUTE_NODES/
// and https://requests.readthedocs.io/en/latest/user/advanced/#timeouts (no timeout: wait for ever).
// Outputs, names and times are examples.
import type { Machine } from '../kit/sim'

// ---------- 1. Which service knows it ----------

export const FACTS = {
  run: {
    label: 'Did dbt run?',
    service: 'postgres',
    lines: [
      '$ psql -d airflow -c \\',
      '  "SELECT dag_id, state',
      '   FROM dag_run"',
      ' dbt_olist | success',
    ],
    note: 'Airflow keeps its DAG runs in its own database in Postgres.',
  },
  pointer: {
    label: 'Current version?',
    service: 'polaris',
    lines: [
      '$ curl "$CATALOG/namespaces/\\',
      '  marts/tables/fct_orders"',
      '{"metadata-location":',
      '  "…/v42.metadata.json", …}',
    ],
    note: 'The catalog knows which metadata file is the current version of a table.',
  },
  board: {
    label: 'Which dashboards?',
    service: 'postgres',
    lines: [
      '$ psql -d metabase -c \\',
      '  "SELECT name',
      '   FROM report_dashboard"',
      ' Sales overview',
    ],
    note: 'Metabase keeps the definitions of its dashboards in Postgres too, in another database. The rows they show are not there.',
  },
  nodes: {
    label: 'Which CNs?',
    service: 'starrocks-fe',
    lines: ['SHOW COMPUTE NODES;', '# shortened', 'IP: starrocks-cn', 'Alive: true'],
    note: 'The FE knows the compute nodes of the engine and whether they are alive.',
  },
} as const
export type Fact = keyof typeof FACTS

// ---------- 2. One process stops, the others do not know ----------

export interface PartialState {
  up: boolean
  /** What StarRocks saw at its last call. */
  seen: 'none' | 'answer' | 'error'
}
export interface PartialEvent {
  type: 'toggle' | 'call'
}
export const PARTIAL: Machine<PartialState, PartialEvent> = {
  initial: { up: true, seen: 'none' },
  intro:
    'Three processes on one machine. They share no memory: a call over TCP is all they have. Stop Polaris and see who notices.',
  step(s, e) {
    if (e.type === 'toggle')
      return s.up
        ? {
            state: { ...s, up: false },
            note: 'Polaris stops. The other two keep running, and nothing tells them about it.',
          }
        : {
            state: { ...s, up: true },
            note: 'Polaris runs again. StarRocks does not know this either, until its next call.',
          }
    return s.up
      ? {
          state: { ...s, seen: 'answer' },
          note: 'StarRocks calls Polaris and gets an answer. That proves it was up a moment ago, no more.',
        }
      : {
          state: { ...s, seen: 'error' },
          note: 'StarRocks calls Polaris and gets an error. From its side a crash, a restart and a wrong address can look the same.',
        }
  },
  next: () => ({ type: 'call' }),
}

// ---------- 3. One object store or three ----------

export const USERS = ['warehouse', 'starrocks-data', 'backups'] as const
export interface ShareState {
  shared: boolean
  down: boolean
}
export interface ShareEvent {
  type: 'design' | 'toggle'
}
export const SHARE: Machine<ShareState, ShareEvent> = {
  initial: { shared: true, down: false },
  intro:
    'One Silo server holds three buckets for three different users. Stop a server, then try the other design.',
  step(s, e) {
    if (e.type === 'design')
      return {
        state: { shared: !s.shared, down: false },
        note: s.shared
          ? 'Now each bucket has a server of its own: three servers to install, watch and upgrade.'
          : 'One server for all three buckets again: one thing to run.',
      }
    if (s.down)
      return {
        state: { ...s, down: false },
        note: 'The server runs again, and every bucket can be read.',
      }
    return {
      state: { ...s, down: true },
      note: s.shared
        ? 'The server stops, and all three buckets are gone at the same time.'
        : 'One server stops. Only the tables in warehouse are gone; the other two buckets still answer.',
    }
  },
  next: () => ({ type: 'toggle' }),
}

// ---------- 4. Who needs the entry point ----------

export interface EntryState {
  up: boolean
  last: { what: 'metabase' | 'airflow' | 'dbt'; ok: boolean } | null
  n: number
}
export interface EntryEvent {
  type: 'metabase' | 'airflow' | 'dbt' | 'toggle'
}
export const ENTRY: Machine<EntryState, EntryEvent> = {
  initial: { up: true, last: null, n: 0 },
  intro:
    'Traefik compares the path of each request with its routes. Open an app, then stop Traefik and try again.',
  step(s, e) {
    if (e.type === 'toggle')
      return {
        state: { ...s, up: !s.up, last: null },
        note: s.up
          ? 'Traefik stops. Every app behind it is still running.'
          : 'Traefik runs again, with the same routes.',
      }
    const ok = s.up || e.type === 'dbt'
    return {
      state: { ...s, last: { what: e.type, ok }, n: (s.n + 1) % 2 },
      note:
        e.type === 'dbt'
          ? `dbt calls starrocks-fe:9030 directly, by its service name. ${s.up ? 'Traefik is not involved.' : 'It works although Traefik is stopped.'}`
          : ok
            ? `The path starts with /${e.type}, so the request goes to ${e.type === 'airflow' ? 'airflow-api-server:8080' : 'metabase:3000'}.`
            : 'The browser cannot connect. The app is healthy, but its only door is closed.',
    }
  },
  next: () => ({ type: 'metabase' }),
}

// ---------- 5. A call that never comes back ----------

export const TIMEOUT_MIN = 10
export const LAST_MIN = 60
export interface WaitState {
  timeout: boolean
  min: number
}
export interface WaitEvent {
  type: 'wait' | 'timeout'
}
export const failed = (s: WaitState) => s.timeout && s.min >= TIMEOUT_MIN
export const WAIT: Machine<WaitState, WaitEvent> = {
  initial: { timeout: false, min: 0 },
  intro:
    'A dbt task has sent its SQL to StarRocks. Then the network drops every packet between the two. Let time pass.',
  step(s, e) {
    if (e.type === 'timeout')
      return {
        state: { timeout: !s.timeout, min: 0 },
        note: s.timeout
          ? 'The same call without a read timeout. The clock starts again.'
          : `The same call with a read timeout of ${TIMEOUT_MIN} minutes. The clock starts again.`,
      }
    if (failed(s) || s.min >= LAST_MIN) return null
    const next = { ...s, min: s.min + 10 }
    return {
      state: next,
      note: failed(next)
        ? `No answer for ${TIMEOUT_MIN} minutes, so the client gives up with an error. The task fails, somebody can see it, and a retry can start.`
        : `Still no answer and no error. Airflow shows the task as running after ${next.min} minutes, because the client is still waiting.`,
    }
  },
  next: () => ({ type: 'wait' }),
}
