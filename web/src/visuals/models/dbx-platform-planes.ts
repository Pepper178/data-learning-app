// One query on its way through the planes, and what each failure takes with it. Checked against
// https://docs.databricks.com/aws/en/getting-started/architecture (control plane and web app in
// the Databricks account; classic compute in your cloud account; serverless compute in the
// Databricks account, same region; workspace storage apart from your tables) and
// https://docs.databricks.com/aws/en/admin/disaster-recovery (a lost node is replaced; the
// workspace depends on the control plane; your data is in your object storage).
//
// The docs do not say what a query that is already running does while the control plane is
// away, so that failure is only offered when no query runs. The sizes are an example.
import { predictOnce } from './predict-once'

export type Compute = 'classic' | 'serverless'
export type Stage =
  'idle' | 'accepted' | 'sent' | 'allowed' | 'read' | 'counted' | 'done' | 'denied'

export interface PlanesState {
  compute: Compute
  stage: Stage
  /** The user has SELECT on main.sales.orders, and the usage grants above it. */
  granted: boolean
  controlUp: boolean
  /** Worker 2 was lost after the read; what it held must be read again. */
  lost: boolean
  /** Read from storage since the last Run. */
  readGb: number
}

export type PlanesEvent =
  | { type: 'go' }
  | { type: 'set'; compute: Compute }
  | { type: 'grant' }
  | { type: 'lose' }
  | { type: 'control' }

export const WORKER_GB = 30
export const RESULT = '40 rows'

export const ACCOUNT: Record<Compute, string> = {
  classic: 'your cloud account',
  serverless: 'Databricks account',
}
const resting = (s: PlanesState) => s.stage === 'idle' || s.stage === 'done' || s.stage === 'denied'

function go(s: PlanesState): { state: PlanesState; note: string } | null {
  const to = (stage: Stage, note: string, more: Partial<PlanesState> = {}) => ({
    state: { ...s, ...more, stage },
    note,
  })
  switch (s.stage) {
    case 'idle':
    case 'denied':
      if (!s.controlUp) return null
      return to(
        'accepted',
        'You press Run. The web app in the control plane receives the query. No data has been read yet.',
        { readGb: 0 },
      )
    case 'accepted':
      return to(
        'sent',
        `The control plane hands the query to the compute in ${s.compute === 'classic' ? 'your cloud account' : 'the Databricks account'}.`,
      )
    case 'sent':
      return s.granted
        ? to(
            'allowed',
            'The compute asks Unity Catalog for main.sales.orders. You have SELECT, so it may read the files of this table.',
          )
        : to(
            'denied',
            'The compute asks Unity Catalog, and you have no SELECT on the table. The query fails, and not one file was read.',
          )
    case 'allowed':
      return to(
        'read',
        'The table has 2 TB, but only 8 files hold December. Each worker reads 4 of them from cloud storage into its memory.',
        { readGb: s.readGb + 2 * WORKER_GB },
      )
    case 'read':
      return s.lost
        ? to(
            'read',
            'Spark runs the lost tasks again: the same 4 files are read from storage once more. The lost machine only had a copy.',
            { lost: false, readGb: s.readGb + WORKER_GB },
          )
        : to(
            'counted',
            `The workers count the orders and combine the counts. 60 GB became ${RESULT}.`,
          )
    case 'counted':
      return to(
        'done',
        `Only the ${RESULT} go to the web app and to your browser. The files of orders are where they were.`,
      )
    case 'done':
      return null
  }
}

function step(s: PlanesState, event: PlanesEvent) {
  switch (event.type) {
    case 'go':
      return go(s)
    case 'set':
      if (event.compute === s.compute) return null
      return {
        state: { ...START, compute: event.compute, granted: s.granted, controlUp: s.controlUp },
        note: `The next query runs on machines in ${event.compute === 'classic' ? 'your cloud account' : 'the Databricks account'}. The files of orders did not move.`,
      }
    case 'grant':
      // Once the check is made, a new grant or a lost one belongs to the next query.
      if (!resting(s) && s.stage !== 'accepted' && s.stage !== 'sent') return null
      return {
        state: {
          ...s,
          granted: !s.granted,
          ...(resting(s) && { stage: 'idle' as const, readGb: 0 }),
        },
        note: s.granted
          ? 'An owner takes SELECT on orders away from you. The change is in Unity Catalog, so it counts for every kind of compute.'
          : 'An owner gives you SELECT on orders in Unity Catalog. Nothing on the compute has to change.',
      }
    case 'lose':
      if (s.stage !== 'read' || s.lost) return null
      return {
        state: { ...s, lost: true },
        note: `The machine of worker 2 is gone, with the rows in its memory. ${
          s.compute === 'classic'
            ? 'The cluster manager asks your cloud provider for a new one.'
            : 'Replacing it is the work of Databricks.'
        }`,
      }
    case 'control':
      if (!resting(s)) return null
      return {
        state: { ...s, controlUp: !s.controlUp },
        note: s.controlUp
          ? 'The control plane is not available. You cannot open the web app or run a new query on any compute. Your files are in cloud storage and are not touched.'
          : 'The control plane is back, and you can run queries again. No table had to be repaired.',
      }
  }
}

const START: PlanesState = {
  compute: 'classic',
  stage: 'idle',
  granted: true,
  controlUp: true,
  lost: false,
  readGb: 0,
}

const ASK = 'Ask Unity Catalog about the table'

export const MACHINE = predictOnce<PlanesState, PlanesEvent>(
  {
    initial: START,
    intro:
      'Your query counts the December orders per country. Step forward to follow the query one way and the data the other way.',
    step,
    next: (s) => (go(s) && s.stage !== 'denied' ? { type: 'go' } : null),
  },
  {
    place: 'planes',
    ask: (s) =>
      s.stage === 'sent'
        ? {
            text: 'the compute has the query. What does it do first?',
            options: ['Read the files of orders', ASK, 'Copy orders to its own disk'],
            answer: ASK,
            why: 'The name main.sales.orders has to be found and your grant checked before any file may be read.',
          }
        : null,
    decides: (event) => event.type === 'go',
  },
)

export const CODE = [
  'SELECT country, count(*) AS orders',
  'FROM main.sales.orders',
  "WHERE order_date >= '2026-12-01'",
  'GROUP BY country;',
]
const LINES: Partial<Record<Stage, number[]>> = {
  accepted: [0, 1, 2, 3],
  sent: [0, 1, 2, 3],
  allowed: [1],
  denied: [1],
  read: [2],
  counted: [0, 3],
}
export const current = (s: PlanesState) => LINES[s.stage] ?? []
