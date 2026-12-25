// Data for the small views of the lesson on the planes. Sources: the architecture page in
// dbx-platform-planes.ts, https://docs.databricks.com/aws/en/compute/sql-warehouse/warehouse-types
// (pro and classic warehouses run in your account) and
// https://docs.databricks.com/aws/en/data-governance/unity-catalog/manage-privileges/privileges
// (reading a table needs USE CATALOG, USE SCHEMA and SELECT). Numbers are examples.
import type { Machine } from '../kit/sim'

/** Learn step 1: what each plane does for a few everyday actions. */
export const ACTIONS = {
  edit: {
    label: 'Edit a cell',
    control: 'saves the new text of the notebook',
    compute: null,
    note: 'Editing needs no machine of the compute plane. No table is read.',
  },
  schedule: {
    label: 'Schedule a job',
    control: 'keeps the job and its schedule',
    compute: null,
    note: 'The schedule is kept by the control plane. The compute plane has work only when a run starts.',
  },
  write: {
    label: 'Write daily_sales',
    control: 'passes the command on',
    compute: 'reads orders, adds up, writes the new files',
    note: 'Now there is data to process, and all of that happens in the compute plane.',
  },
} as const
export type Action = keyof typeof ACTIONS

/** Learn step 2: whose account runs the machines. */
export const RUNNERS = {
  cluster: { label: 'All-purpose cluster', yours: true, machines: 3 },
  pro: { label: 'Pro SQL warehouse', yours: true, machines: 3 },
  serverless: { label: 'Serverless SQL warehouse', yours: false, machines: 0 },
} as const
export type Runner = keyof typeof RUNNERS

/** Learn step 3: memory ends with the compute, files do not. */
export interface StopState {
  up: boolean
  inMemory: boolean
  saved: boolean
}
export type StopEvent = { type: 'count' } | { type: 'save' } | { type: 'stop' }
export const STOP: Machine<StopState, StopEvent> = {
  initial: { up: true, inMemory: false, saved: false },
  intro: 'A cluster is running. Build a result, then stop the cluster and see what is left.',
  step: (s, event) => {
    switch (event.type) {
      case 'count':
        if (s.inMemory) return null
        return {
          state: { ...s, up: true, inMemory: true },
          note: s.up
            ? 'The cluster reads orders and keeps the counts in its memory.'
            : 'A new cluster starts and reads orders again. The table is the same as before.',
        }
      case 'save':
        if (!s.inMemory || s.saved) return null
        return {
          state: { ...s, saved: true },
          note: 'The counts are written as a table. Its files are now in cloud storage next to orders.',
        }
      case 'stop':
        if (!s.up) return null
        return {
          state: { ...s, up: false, inMemory: false },
          note: !s.inMemory
            ? 'The machines are gone. The tables are not, because they were never on them.'
            : s.saved
              ? 'The machines are gone, and the counts in memory with them. The table order_counts is safe.'
              : 'The machines are gone, and so are the counts: they were only in memory.',
        }
    }
  },
  next: () => null,
}

/** Learn step 4: a read needs a grant at each of the three levels. */
export const GRANTS = ['USE CATALOG', 'USE SCHEMA', 'SELECT'] as const
export type Grant = (typeof GRANTS)[number]
export const LEVELS: Record<Grant, string> = {
  'USE CATALOG': 'main',
  'USE SCHEMA': 'main.sales',
  SELECT: 'main.sales.orders',
}
export const missing = (has: ReadonlySet<Grant>) => GRANTS.filter((g) => !has.has(g))
