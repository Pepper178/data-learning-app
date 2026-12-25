// Small models for the Learn steps of variables and overrides. Checked against
// https://docs.databricks.com/aws/en/dev-tools/bundles/variables (substitutions, lookup) and
// .../dev-tools/bundles/job-task-override (tasks merge by task_key; the target wins). Values are
// examples.
export interface Task {
  key: string
  setting: string
  from: 'shared' | 'target'
}

export function tasks(target: 'dev' | 'prod'): Task[] {
  return [
    { key: 'extract', setting: '2 workers', from: 'shared' },
    target === 'prod'
      ? { key: 'load', setting: '8 workers', from: 'target' }
      : { key: 'load', setting: '2 workers', from: 'shared' },
  ]
}

export const WAREHOUSE: Record<'dev' | 'prod', string> = { dev: 'a1f0c2', prod: '9c42be' }
