// Which grants let the group analysts read main.sales.orders. From the Databricks docs: reading
// a table needs USE CATALOG on its catalog, USE SCHEMA on its schema and SELECT on the table
// (SELECT alone is not enough); a grant on a catalog or schema applies to all current and
// future objects inside it; REVOKE removes a grant.
export type Grants = 'select' | 'table' | 'schema' | 'catalog'

export interface Access {
  orders: boolean
  newTable: boolean
  why: string
  code: string[]
}

export function access(g: Grants, revoked: boolean): Access {
  if (revoked) {
    const on =
      g === 'catalog'
        ? 'CATALOG main'
        : g === 'schema'
          ? 'SCHEMA main.sales'
          : 'TABLE main.sales.orders'
    return {
      orders: false,
      newTable: false,
      why: 'REVOKE removes the SELECT where it was granted. The USE privileges remain, so the group still sees the catalog and schema but reads nothing',
      code: ['REVOKE SELECT', `  ON ${on}`, '  FROM analysts;'],
    }
  }
  if (g === 'select')
    return {
      orders: false,
      newTable: false,
      why: 'SELECT on the table is not enough: without USE CATALOG and USE SCHEMA the group cannot reach it',
      code: ['GRANT SELECT', '  ON TABLE main.sales.orders', '  TO analysts;'],
    }
  if (g === 'table')
    return {
      orders: true,
      newTable: false,
      why: 'The two USE privileges open the path and SELECT on orders allows the read. A table added later needs its own grant',
      code: [
        'GRANT USE CATALOG ON CATALOG main',
        '  TO analysts;',
        'GRANT USE SCHEMA',
        '  ON SCHEMA main.sales',
        '  TO analysts;',
        'GRANT SELECT',
        '  ON TABLE main.sales.orders',
        '  TO analysts;',
      ],
    }
  if (g === 'schema')
    return {
      orders: true,
      newTable: true,
      why: 'SELECT on the schema covers every table in it, now and later, so a new table is readable at once',
      code: [
        'GRANT USE CATALOG ON CATALOG main',
        '  TO analysts;',
        'GRANT USE SCHEMA, SELECT',
        '  ON SCHEMA main.sales',
        '  TO analysts;',
      ],
    }
  return {
    orders: true,
    newTable: true,
    why: 'Grants on the catalog cover every schema and table in it, now and later. Broad: the group reads all of main',
    code: ['GRANT USE CATALOG, USE SCHEMA,', '  SELECT ON CATALOG main', '  TO analysts;'],
  }
}
