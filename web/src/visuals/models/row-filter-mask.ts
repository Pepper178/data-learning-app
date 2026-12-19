// Row filters and column masks on a customers table, per table or by an ABAC policy. From the
// Databricks docs: per-table filters and masks are SQL functions bound with ALTER TABLE ... SET
// ROW FILTER and ALTER COLUMN ... SET MASK; ABAC policies (CREATE POLICY ... ROW FILTER /
// COLUMN MASK ... TO ... EXCEPT ... MATCH COLUMNS has_tag(...)) attach to a catalog or schema
// and apply to every matching table, including tables created later.
export type Viewer = 'eu' | 'us' | 'admin'
export type Mechanism = 'table' | 'abac'

export interface Row {
  id: string
  region: 'EU' | 'US'
  email: string
}

export const ROWS: Row[] = [
  { id: 'c1', region: 'EU', email: 'lena@mail.de' },
  { id: 'c2', region: 'US', email: 'sam@mail.us' },
  { id: 'c3', region: 'EU', email: 'ana@mail.pt' },
  { id: 'c4', region: 'US', email: 'joe@mail.us' },
  { id: 'c5', region: 'EU', email: 'tom@mail.fr' },
  { id: 'c6', region: 'US', email: 'kim@mail.us' },
]

export function visible(v: Viewer): Row[] {
  if (v === 'admin') return ROWS
  return ROWS.filter((r) => r.region === (v === 'eu' ? 'EU' : 'US'))
}

export function emailShown(v: Viewer, r: Row): string {
  return v === 'admin' ? r.email : '***'
}

/** Whether a new table with tagged region and email columns is protected too. */
export function newTableProtected(m: Mechanism): boolean {
  return m === 'abac'
}

export function code(m: Mechanism): string[] {
  if (m === 'table')
    return [
      'CREATE FUNCTION region_f(r STRING)',
      'RETURN is_account_group_member(',
      "         'admins')",
      '  OR is_account_group_member(',
      "       lower(r) || '_analysts');",
      'ALTER TABLE customers',
      '  SET ROW FILTER region_f',
      '  ON (region);',
      '',
      'CREATE FUNCTION email_m(e STRING)',
      'RETURN CASE',
      '  WHEN is_account_group_member(',
      "    'admins') THEN e",
      "  ELSE '***' END;",
      'ALTER TABLE customers ALTER COLUMN',
      '  email SET MASK email_m;',
    ]
  return [
    "-- columns tagged 'region', 'pii'",
    'CREATE POLICY region_rows',
    'ON SCHEMA main.crm',
    'ROW FILTER region_f',
    'TO `account users`',
    'EXCEPT `admins`',
    'FOR TABLES',
    "MATCH COLUMNS has_tag('region')",
    '  AS r USING COLUMNS (r);',
    '',
    'CREATE POLICY mask_pii',
    'ON SCHEMA main.crm',
    'COLUMN MASK email_m',
    'TO `account users`',
    'EXCEPT `admins`',
    'FOR TABLES',
    "MATCH COLUMNS has_tag('pii')",
    '  AS c ON COLUMN c;',
  ]
}

export function why(v: Viewer, m: Mechanism): string {
  const who =
    v === 'admin'
      ? 'An admin sees all six rows and real emails'
      : `A member of ${v}_analysts sees only ${v.toUpperCase()} rows, with emails masked`
  const how =
    m === 'table'
      ? 'The filter and mask are bound to this one table; a new table needs its own ALTER TABLE'
      : 'The policies sit on the schema and match tagged columns, so a new tagged table is covered at once'
  return `${who}. ${how}`
}
