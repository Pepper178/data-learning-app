// bundle deploy compares databricks.yml with the state of what it deployed before. Checked
// against https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands (resources are
// tracked by ID in a state stored in the workspace; a removed resource is removed on deploy;
// bundle identity is name, target and workspace; destroy deletes what was deployed) and
// .../dev-tools/bundles/deployment-modes (development: [dev <short name>] prefix, paused
// schedules). "Renaming a deployed resource recreates it" (unbind, rename and bind keeps it):
// https://github.com/databricks/cli/blob/main/CHANGELOG.md, v1.32.0. Job IDs are examples.
import type { Machine, Outcome } from '../kit/sim'
import { predictOnce } from './predict-once'

export type Target = 'dev' | 'prod'
export type Key = 'orders_daily' | 'orders_etl' | 'report'

export interface Resource {
  key: Key
  /** Version of its definition in the YAML. */
  rev: number
}

export interface Job extends Resource {
  id: number
  bundle: string
  target: Target
}

export interface BundleState {
  name: 'orders' | 'sales'
  target: Target
  yaml: readonly Resource[]
  /** Every job in the workspace; the state of one deployment is those of its name and target. */
  jobs: readonly Job[]
  nextId: number
  deploys: number
  /** report has been in the YAML. */
  added: boolean
}

export type BundleEvent =
  | { type: 'deploy' }
  | { type: 'edit' }
  | { type: 'report' }
  | { type: 'rename' }
  | { type: 'name' }
  | { type: 'target' }
  | { type: 'destroy' }

export const tracked = (s: BundleState) =>
  s.jobs.filter((j) => j.bundle === s.name && j.target === s.target)

export const jobName = (j: Job) => (j.target === 'dev' ? `[dev ana] ${j.key}` : j.key)

export interface Plan {
  create: Key[]
  update: Key[]
  remove: Job[]
}

export function plan(s: BundleState): Plan {
  const have = tracked(s)
  return {
    create: s.yaml.filter((r) => !have.some((j) => j.key === r.key)).map((r) => r.key),
    update: s.yaml
      .filter((r) => have.some((j) => j.key === r.key && j.rev !== r.rev))
      .map((r) => r.key),
    remove: have.filter((j) => !s.yaml.some((r) => r.key === j.key)),
  }
}

const inSync = (s: BundleState) => {
  const p = plan(s)
  return p.create.length + p.update.length + p.remove.length === 0
}

function deploy(s: BundleState): Outcome<BundleState> {
  const p = plan(s)
  let id = s.nextId
  const kept = s.jobs
    .filter((j) => !p.remove.includes(j))
    .map((j) => {
      const r = s.yaml.find((x) => x.key === j.key)
      return j.bundle === s.name && j.target === s.target && r ? { ...j, rev: r.rev } : j
    })
  const made = s.yaml
    .filter((r) => p.create.includes(r.key))
    .map((r) => ({ ...r, id: id++, bundle: s.name, target: s.target }))
  const said = [
    ...made.map((j) => `create job ${j.id} (${j.key})`),
    ...tracked(s)
      .filter((j) => p.update.includes(j.key))
      .map((j) => `update job ${j.id} in place`),
    ...p.remove.map((j) => `delete job ${j.id} (${j.key})`),
  ]
  return {
    state: { ...s, jobs: [...kept, ...made], nextId: id, deploys: s.deploys + 1 },
    note: said.length
      ? `bundle deploy -t ${s.target}: ${said.join(', ')}. The state now matches the YAML.`
      : `bundle deploy -t ${s.target}: the YAML matches the state, so no job changes.`,
  }
}

function step(s: BundleState, e: BundleEvent): Outcome<BundleState> | null {
  const to = (more: Partial<BundleState>, note: string) => ({ state: { ...s, ...more }, note })
  const deployed = (k: Key) => tracked(s).some((j) => j.key === k)
  const has = (k: Key) => s.yaml.some((r) => r.key === k)
  switch (e.type) {
    case 'deploy':
      return deploy(s)
    case 'edit':
      return to(
        { yaml: s.yaml.map((r, i) => (i === 0 ? { ...r, rev: r.rev + 1 } : r)) },
        'You change the first job in the YAML. Nothing in the workspace changes until a deploy.',
      )
    case 'report':
      return has('report')
        ? to(
            { yaml: s.yaml.filter((r) => r.key !== 'report') },
            `You delete report from the YAML.${deployed('report') ? ' The job is still in the workspace.' : ' It was not deployed here.'}`,
          )
        : to(
            { yaml: [...s.yaml, { key: 'report', rev: 1 }], added: true },
            'You add a job report to the YAML.',
          )
    case 'rename':
      return has('orders_daily')
        ? to(
            {
              yaml: s.yaml.map((r) => (r.key === 'orders_daily' ? { ...r, key: 'orders_etl' } : r)),
            },
            `You rename the resource key to orders_etl.${deployed('orders_daily') ? ' The state only knows orders_daily.' : ' No deploy here has used the old key.'}`,
          )
        : null
    case 'name':
      return to(
        { name: s.name === 'orders' ? 'sales' : 'orders' },
        `bundle.name is now ${s.name === 'orders' ? 'sales' : 'orders'}. A bundle is known by name, target and workspace, so it has a different state.`,
      )
    case 'target':
      return to(
        { target: s.target === 'dev' ? 'prod' : 'dev' },
        `Commands now use -t ${s.target === 'dev' ? 'prod' : 'dev'}, which has its own state.`,
      )
    case 'destroy': {
      const gone = tracked(s)
      if (gone.length === 0) return null
      return to(
        { jobs: s.jobs.filter((j) => !gone.includes(j)) },
        `bundle destroy -t ${s.target} deletes the ${gone.length === 1 ? 'job' : `${gone.length} jobs`} in this state.${s.jobs.length > gone.length ? ' Others stay.' : ''}`,
      )
    }
  }
}

function next(s: BundleState): BundleEvent | null {
  if (s.deploys === 0 || !inSync(s)) return { type: 'deploy' }
  if ((s.yaml[0]?.rev ?? 1) === 1) return { type: 'edit' }
  if (!s.added) return { type: 'report' }
  return s.yaml.some((r) => r.key === 'report') ? { type: 'report' } : null
}

const RAW: Machine<BundleState, BundleEvent> = {
  initial: {
    name: 'orders',
    target: 'dev',
    yaml: [{ key: 'orders_daily', rev: 1 }],
    jobs: [],
    nextId: 101,
    deploys: 0,
    added: false,
  },
  intro: 'databricks.yml defines one job. Nothing is deployed yet. Press Forward.',
  step,
  next,
}

export const MACHINE = predictOnce(RAW, {
  place: 'workspace',
  ask: (s) => {
    const job = plan(s).remove[0]
    return job
      ? {
          text: `${job.key} is no longer in the YAML. What does the next deploy do with job ${job.id}?`,
          options: ['Keeps it', 'Deletes it', 'Renames it'],
          answer: 'Deletes it',
          why: 'The state says this bundle made the job, and the YAML no longer asks for it.',
        }
      : null
  },
  decides: (e, s) => e.type === 'deploy' && plan(s).remove.length > 0,
})
