// Three requests on the marketplace's data platform (platform-compose names), hop by hop.
// Stopping one service shows which requests still work: a request fails at the first hop
// that needs the stopped service.
export type Service =
  'traefik' | 'airflow' | 'postgres' | 'metabase' | 'starrocks' | 'polaris' | 'silo'
export type RequestKind = 'airflow-ui' | 'dashboard' | 'dbt-run'

export interface Hop {
  from: string
  to: string
  /** Protocol and port, e.g. "HTTP :8080". */
  via: string
  /** The service this hop needs up. */
  needs: Service
  /** Line of the request's code panel this hop comes from. */
  line: number
}

export interface RequestPath {
  label: string
  codeLabel: string
  code: readonly string[]
  hops: readonly Hop[]
}

export const REQUESTS: Record<RequestKind, RequestPath> = {
  'airflow-ui': {
    label: 'Open the Airflow UI',
    codeLabel: 'routes.yml and the Airflow database URL',
    code: [
      'routers:',
      '  airflow:',
      '    rule: PathPrefix(`/airflow`)',
      '    service: airflow',
      'services:',
      '  airflow:',
      '    loadBalancer:',
      '      servers: [{url: http://airflow-api-server:8080}]',
      '# Airflow keeps DAG runs in Postgres',
      'AIRFLOW__DATABASE__SQL_ALCHEMY_CONN:',
      '  postgresql+psycopg2://airflow:…@postgres:5432/airflow',
    ],
    hops: [
      { from: 'browser', to: 'traefik', via: 'HTTP :80', needs: 'traefik', line: 2 },
      { from: 'traefik', to: 'airflow-api-server', via: 'HTTP :8080', needs: 'airflow', line: 7 },
      { from: 'airflow-api-server', to: 'postgres', via: 'SQL :5432', needs: 'postgres', line: 10 },
    ],
  },
  dashboard: {
    label: 'Load a Metabase dashboard',
    codeLabel: 'routes.yml and the StarRocks catalog',
    code: [
      'metabase:',
      '  rule: PathPrefix(`/metabase/`)',
      '  service: metabase   # http://metabase:3000',
      '# Metabase keeps dashboards in Postgres',
      'MB_DB_HOST: postgres',
      '# Metabase reads StarRocks: starrocks-fe:9030',
      'CREATE EXTERNAL CATALOG warehouse PROPERTIES (',
      '  "iceberg.catalog.uri" =',
      '    "http://polaris:8181/api/catalog",',
      '  "aws.s3.endpoint" = "http://silo:9000")',
    ],
    hops: [
      { from: 'browser', to: 'traefik', via: 'HTTP :80', needs: 'traefik', line: 1 },
      { from: 'traefik', to: 'metabase', via: 'HTTP :3000', needs: 'metabase', line: 2 },
      { from: 'metabase', to: 'postgres', via: 'SQL :5432', needs: 'postgres', line: 4 },
      { from: 'metabase', to: 'starrocks-fe', via: 'MySQL :9030', needs: 'starrocks', line: 5 },
      { from: 'starrocks', to: 'polaris', via: 'Iceberg REST :8181', needs: 'polaris', line: 8 },
      { from: 'starrocks-cn', to: 'silo', via: 'S3 :9000', needs: 'silo', line: 9 },
    ],
  },
  'dbt-run': {
    label: 'Run the nightly dbt models',
    codeLabel: 'dbt_olist DAG and its connections',
    code: [
      'DbtDag(dag_id="dbt_olist",',
      '       schedule="0 2 * * *")',
      '# the scheduler and its task state',
      'AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: …@postgres:5432/airflow',
      '# dbt runs SQL on StarRocks',
      'DBT_STARROCKS_HOST: starrocks-fe',
      '# StarRocks commits through Polaris, writes to Silo',
      '"iceberg.catalog.uri" = "http://polaris:8181/api/catalog"',
      '"aws.s3.endpoint" = "http://silo:9000"',
    ],
    hops: [
      { from: 'scheduler', to: 'postgres', via: 'SQL :5432', needs: 'postgres', line: 3 },
      { from: 'dbt task', to: 'starrocks-fe', via: 'MySQL :9030', needs: 'starrocks', line: 5 },
      { from: 'starrocks-cn', to: 'silo', via: 'S3 :9000', needs: 'silo', line: 8 },
      { from: 'starrocks', to: 'polaris', via: 'Iceberg REST :8181', needs: 'polaris', line: 7 },
    ],
  },
}

export interface Walk {
  /** Hops reached, each with whether it worked. */
  hops: { hop: Hop; ok: boolean }[]
  /** Index of the failing hop, or null when the request works. */
  failedAt: number | null
}

/** Follow the request until it reaches a stopped service. */
export function walk(kind: RequestKind, stopped: Service | null): Walk {
  const out: Walk = { hops: [], failedAt: null }
  for (const [i, hop] of REQUESTS[kind].hops.entries()) {
    const ok = hop.needs !== stopped
    out.hops.push({ hop, ok })
    if (!ok) {
      out.failedAt = i
      break
    }
  }
  return out
}

/** Which of the three requests still work with one service stopped. */
export function working(stopped: Service | null): RequestKind[] {
  return (Object.keys(REQUESTS) as RequestKind[]).filter((k) => walk(k, stopped).failedAt === null)
}
