// The Unity Catalog object hierarchy and its principals. From the Databricks docs: a metastore
// holds catalogs; catalogs hold schemas; schemas hold tables, views, volumes, functions and
// models, named catalog.schema.object; grantees are users, groups or service principals.
export type Level = 'metastore' | 'catalog' | 'schema' | 'table' | 'volume'
export type Principal = 'user' | 'group' | 'sp'

export interface LevelInfo {
  path: string[]
  name: string
  holds: string
  sql: string[]
}

export const LEVELS: Record<Level, LevelInfo> = {
  metastore: {
    path: ['metastore'],
    name: '(one per region)',
    holds: 'catalogs',
    sql: ['-- set up by an account admin;', '-- workspaces attach to it'],
  },
  catalog: {
    path: ['metastore', 'main'],
    name: 'main',
    holds: 'schemas',
    sql: ['CREATE CATALOG main;'],
  },
  schema: {
    path: ['metastore', 'main', 'sales'],
    name: 'main.sales',
    holds: 'tables, views, volumes',
    sql: ['CREATE SCHEMA main.sales;'],
  },
  table: {
    path: ['metastore', 'main', 'sales', 'orders'],
    name: 'main.sales.orders',
    holds: 'rows',
    sql: ['CREATE TABLE main.sales.orders', '  (id BIGINT, amount DOUBLE);'],
  },
  volume: {
    path: ['metastore', 'main', 'sales', 'landing'],
    name: 'main.sales.landing',
    holds: 'files',
    sql: ['CREATE VOLUME main.sales.landing;', '-- /Volumes/main/sales/landing'],
  },
}

export const PRINCIPALS: Record<Principal, { example: string; use: string }> = {
  user: { example: 'ana@example.com', use: 'a person who signs in' },
  group: { example: 'analysts', use: 'grant once to many people' },
  sp: { example: 'etl-prod (an ID)', use: 'jobs and CI, not a person' },
}
