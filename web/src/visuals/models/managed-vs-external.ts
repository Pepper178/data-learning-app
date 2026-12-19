// What DROP, UNDROP and SET MANAGED do to managed and external tables. From the Databricks
// docs: a managed table's data lives in Unity Catalog managed storage and is deleted after the
// recovery period (7 days by default) once dropped; UNDROP TABLE recovers a dropped table
// within that period; dropping an external table removes only the metadata, and the files stay
// in your storage; ALTER TABLE ... SET MANAGED converts an external Delta table to managed.
export type Kind = 'managed' | 'external'
export type Action = 'drop' | 'undrop' | 'convert'

export interface Outcome {
  metadata: string
  files: string
  note: string
  code: string[]
}

export function outcome(k: Kind, a: Action): Outcome {
  const create =
    k === 'managed'
      ? ['CREATE TABLE main.sales.orders', '  (id BIGINT, amount DOUBLE);']
      : [
          'CREATE TABLE main.sales.orders',
          '  (id BIGINT, amount DOUBLE)',
          "LOCATION 's3://acme-raw/orders';",
        ]
  if (a === 'drop')
    return k === 'managed'
      ? {
          metadata: 'removed',
          files: 'deleted after 7 days',
          note: 'Unity Catalog owns the files of a managed table, so it deletes them once the recovery period ends',
          code: [...create, 'DROP TABLE main.sales.orders;'],
        }
      : {
          metadata: 'removed',
          files: 'kept in your bucket',
          note: 'Dropping an external table removes only its entry in Unity Catalog; the files stay, and you delete them yourself if you want them gone',
          code: [...create, 'DROP TABLE main.sales.orders;'],
        }
  if (a === 'undrop')
    return {
      metadata: 'restored',
      files: k === 'managed' ? 'restored' : 'never removed',
      note: 'UNDROP TABLE brings back a dropped managed or external table within the recovery period, 7 days by default',
      code: ['DROP TABLE main.sales.orders;', 'UNDROP TABLE main.sales.orders;'],
    }
  return k === 'external'
    ? {
        metadata: 'now managed',
        files: 'moved to managed storage',
        note: 'SET MANAGED turns an external Delta table into a managed one with the same name; the old files are kept for 14 days so you can roll back',
        code: ['ALTER TABLE main.sales.orders', '  SET MANAGED;'],
      }
    : {
        metadata: 'no change',
        files: 'no change',
        note: 'The table is already managed; SET MANAGED is for external tables',
        code: ['-- already managed: nothing to do'],
      }
}
