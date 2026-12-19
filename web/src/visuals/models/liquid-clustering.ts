// How the layout of a 16-file orders table changes what a query reads. The file counts are
// illustrative. From the Databricks docs: liquid clustering (CLUSTER BY, up to 4 keys) replaces
// partitioning and ZORDER, keys can change with ALTER TABLE ... CLUSTER BY without rewriting
// existing data, OPTIMIZE clusters incrementally, and it cannot be combined with PARTITIONED BY.
export type Layout = 'none' | 'partition' | 'cluster1' | 'cluster2'
export type Filter = 'date' | 'customer'

export const FILES = 16

const READ: Record<Layout, Record<Filter, number>> = {
  none: { date: 16, customer: 16 },
  partition: { date: 2, customer: 16 },
  cluster1: { date: 16, customer: 1 },
  cluster2: { date: 4, customer: 4 },
}

export function filesRead(l: Layout, f: Filter): number {
  return READ[l][f]
}

export function changeKeys(l: Layout): string {
  if (l === 'partition') return 'rewrite the table'
  if (l === 'none') return 'add CLUSTER BY'
  return 'ALTER, no rewrite'
}

export function code(l: Layout): string[] {
  const head = [
    'CREATE TABLE main.sales.orders',
    '  (order_id BIGINT,',
    '   order_date DATE,',
    '   customer_id BIGINT)',
  ]
  if (l === 'none') return [...head.slice(0, -1), '   customer_id BIGINT);']
  if (l === 'partition') return [...head, 'PARTITIONED BY (order_date);']
  if (l === 'cluster1')
    return [...head, 'CLUSTER BY (customer_id);', '', 'OPTIMIZE main.sales.orders;']
  return [
    ...head,
    'CLUSTER BY (order_date,',
    '            customer_id);',
    '',
    '-- later, keys change in place:',
    'ALTER TABLE main.sales.orders',
    '  CLUSTER BY (customer_id);',
  ]
}

export function why(l: Layout, f: Filter): string {
  const what = f === 'date' ? 'one day' : 'one customer'
  if (l === 'none') return `With no layout, finding ${what} means reading every file`
  if (l === 'partition')
    return f === 'date'
      ? 'Partitioning by date skips every other day’s folder, but the key is fixed: changing it rewrites the table'
      : 'Partitioning by date does not help a customer filter, so every file is read'
  if (l === 'cluster1')
    return f === 'customer'
      ? 'Clustering by customer_id groups each customer’s rows, so one file is read'
      : 'Clustering by customer_id does not help a date filter'
  return 'Clustering by both keys skips most files for either filter, and the keys can change later without rewriting the data'
}
