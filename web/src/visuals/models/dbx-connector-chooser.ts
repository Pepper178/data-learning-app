// Matching a source to an ingestion method. Simplified from the Databricks ingestion docs:
// Lakeflow Connect managed connectors cover databases (with CDC), SaaS apps such as Salesforce,
// and some file sources, with Databricks running auth, retries and schema evolution; Auto Loader
// suits millions of files in cloud storage; COPY INTO suits thousands of files; a Spark JDBC
// read reads a database table but picks up only changes if you code that yourself.
// "Fit" is a teaching judgement, not a Databricks rule.
export type Source = 'salesforce' | 'sqlserver' | 'files'
export type Method = 'managed' | 'autoloader' | 'copyinto' | 'jdbc'
export type Verdict = 'good fit' | 'works, not ideal' | 'does not fit'

export interface Check {
  id: string
  label: string
  ok: boolean
  why: string
}

export interface Result {
  checks: Check[]
  verdict: Verdict
}

export const SOURCES: Record<Source, string> = {
  salesforce: 'Salesforce accounts and opportunities, every hour',
  sqlserver: 'A SQL Server orders database, inserts and updates every hour',
  files: 'Partner JSON files in cloud storage, millions a month',
}

export function code(m: Method): string[] {
  if (m === 'managed')
    return [
      '# Lakeflow Connect: set up in the UI or with an API.',
      '# Databricks creates an ingestion pipeline',
      '# that writes streaming tables in Unity Catalog.',
    ]
  if (m === 'autoloader')
    return [
      'spark.readStream.format("cloudFiles")',
      '  .option("cloudFiles.format", "json")',
      '  .load(source_path)',
    ]
  if (m === 'copyinto')
    return ['COPY INTO main.bronze.raw_in', "FROM 'source_path'", 'FILEFORMAT = JSON;']
  return [
    'spark.read.format("jdbc")',
    '  .option("url", jdbc_url)',
    '  .option("dbtable", "dbo.orders")',
    '  .load()',
  ]
}

function reads(s: Source, m: Method): Check {
  const ok = m === 'managed' ? s !== 'files' : m === 'jdbc' ? s === 'sqlserver' : s === 'files'
  const why = ok
    ? m === 'managed'
      ? s === 'salesforce'
        ? 'Salesforce has a managed connector'
        : 'SQL Server has a managed database connector with CDC'
      : m === 'jdbc'
        ? 'Spark reads any table its JDBC driver can reach'
        : 'It reads files in cloud storage or a volume'
    : m === 'managed'
      ? 'Managed file connectors cover sources such as SharePoint, not your cloud bucket'
      : m === 'jdbc'
        ? s === 'files'
          ? 'JDBC reads databases, not files'
          : 'Salesforce is a SaaS API, not a database you point JDBC at'
        : 'It reads files, not a database or a SaaS API'
  return { id: 'reads', label: 'Reads this source', ok, why }
}

function changes(s: Source, m: Method): Check {
  if (m === 'jdbc')
    return {
      id: 'changes',
      label: 'Picks up only changes',
      ok: false,
      why: 'A JDBC read rereads the table unless you code a watermark filter yourself',
    }
  return {
    id: 'changes',
    label: 'Picks up only changes',
    ok: true,
    why:
      m === 'managed'
        ? s === 'sqlserver'
          ? 'The connector reads the change log, so updates arrive too'
          : 'The connector loads new and changed records'
        : 'It records which files it loaded and reads only new ones',
  }
}

function scale(s: Source, m: Method): Check {
  if (s === 'files' && m === 'copyinto')
    return {
      id: 'scale',
      label: 'Fits the volume and upkeep',
      ok: false,
      why: 'COPY INTO suits thousands of files; for millions Databricks points to Auto Loader',
    }
  if (m === 'jdbc')
    return {
      id: 'scale',
      label: 'Fits the volume and upkeep',
      ok: false,
      why: 'You own the code, retries and schema changes',
    }
  return {
    id: 'scale',
    label: 'Fits the volume and upkeep',
    ok: true,
    why:
      m === 'managed'
        ? 'Databricks runs auth, retries and schema evolution'
        : m === 'autoloader'
          ? 'It is built for millions of files'
          : 'A few SQL lines to keep up',
  }
}

export function judge(s: Source, m: Method): Result {
  const read = reads(s, m)
  const checks = [read, changes(s, m), scale(s, m)]
  const verdict: Verdict = !read.ok
    ? 'does not fit'
    : checks.every((c) => c.ok)
      ? 'good fit'
      : 'works, not ideal'
  return { checks, verdict }
}
