// Small models for the Learn steps of the bundle lessons. Sources as in bundle-deploy-state.ts
// and, for merging by task_key, https://docs.databricks.com/aws/en/dev-tools/bundles/job-task-override.
// Lookups: .../dev-tools/bundles/variables. IDs, paths and sizes are examples.
export const MAPPINGS = {
  jobs: {
    line: 'resources: jobs: orders_daily',
    becomes: 'a job in the workspace',
  },
  pipelines: {
    line: 'resources: pipelines: orders_dlt',
    becomes: 'a Lakeflow pipeline in the workspace',
  },
  schemas: {
    line: 'resources: schemas: sales',
    becomes: 'a schema in Unity Catalog',
  },
} as const
export type Mapping = keyof typeof MAPPINGS

export const MODE_CASES = {
  branch: {
    label: 'Wrong branch',
    setup: 'git.branch: main, deploy from a feature branch',
    prod: 'refused',
    why: 'Production mode compares the branch with git.branch. --force would override it.',
  },
  pipeline: {
    label: 'Dev pipeline',
    setup: 'a pipeline with development: true',
    prod: 'refused',
    why: 'Production mode requires development: false on pipelines.',
  },
  ok: {
    label: 'All in order',
    setup: 'main branch, run_as a service principal',
    prod: 'deployed',
    why: 'The checks pass, names get no prefix and schedules stay as written.',
  },
} as const
export type ModeCase = keyof typeof MODE_CASES

export const WAREHOUSES = { dev: 'a1f0', prod: '9c42' } as const
