// One query from the workspace UI to the data and back, on classic or serverless compute.
// Simplified from the Databricks architecture docs: the control plane (backend services such
// as the web app) runs in the Databricks account; classic compute runs in your cloud account;
// serverless compute runs in a compute plane in the Databricks account, in the same region.
// Table data stays in cloud object storage in both cases.
export type Compute = 'classic' | 'serverless'

export type Place = 'browser' | 'control' | 'compute' | 'storage'

export interface Hop {
  id: string
  from: Place
  to: Place
  what: string
  line: number
}

export interface Trip {
  hops: Hop[]
  /** Account the compute machines run in. */
  computeAccount: 'your cloud account' | 'Databricks account'
  /** Where the orders files are, before and after: they never move. */
  dataStays: 'your cloud storage'
}

export function code(): string[] {
  return [
    'SELECT country, count(*) AS orders',
    'FROM main.sales.orders',
    "WHERE order_date >= '2026-12-01'",
    'GROUP BY country;',
  ]
}

export function trip(compute: Compute): Trip {
  const machines =
    compute === 'classic'
      ? 'the cluster VMs in your cloud account'
      : 'serverless compute in the Databricks account, same region'
  return {
    hops: [
      {
        id: 'run',
        from: 'browser',
        to: 'control',
        what: 'You press Run; the web app in the control plane receives the query',
        line: 0,
      },
      {
        id: 'send',
        from: 'control',
        to: 'compute',
        what: `The control plane hands the query to ${machines}`,
        line: 0,
      },
      {
        id: 'grant',
        from: 'compute',
        to: 'control',
        what: 'Unity Catalog checks your grant on main.sales.orders before the compute may read its files',
        line: 1,
      },
      {
        id: 'read',
        from: 'compute',
        to: 'storage',
        what: 'The compute reads only the December files of orders from cloud storage',
        line: 2,
      },
      {
        id: 'agg',
        from: 'compute',
        to: 'compute',
        what: 'The compute counts orders per country',
        line: 3,
      },
      {
        id: 'result',
        from: 'compute',
        to: 'browser',
        what: 'About 40 result rows go back to your browser; the orders files stay where they were',
        line: 3,
      },
    ],
    computeAccount: compute === 'classic' ? 'your cloud account' : 'Databricks account',
    dataStays: 'your cloud storage',
  }
}
