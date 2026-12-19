// A GitHub Actions workflow that validates and deploys a bundle. From the Databricks docs: a
// pull request deploys and runs the dev target, a merge to main deploys prod; the target can
// come from DATABRICKS_BUNDLE_TARGET; workload identity federation (github-oidc with a service
// principal and id-token: write) needs no Databricks secret in CI; validate checks the
// configuration, deploy creates or updates resources, and run starts a job.
export type Event = 'pr' | 'main'
export type Auth = 'oidc' | 'pat'
export type StageState = 'passed' | 'failed' | 'skipped'

export interface Stage {
  name: string
  state: StageState
}

export interface Result {
  target: string
  stages: Stage[]
  secret: string
  outcome: string
  ok: boolean
}

export function simulate(event: Event, broken: boolean, auth: Auth): Result {
  const target = event === 'pr' ? 'dev' : 'prod'
  const names = [
    'checkout',
    'setup-cli',
    'bundle validate',
    'bundle deploy',
    ...(event === 'pr' ? ['bundle run orders_daily'] : []),
  ]
  const stages: Stage[] = names.map((name, i) => ({
    name,
    state: !broken || i < 2 ? 'passed' : i === 2 ? 'failed' : 'skipped',
  }))
  return {
    target,
    stages,
    secret: auth === 'oidc' ? 'none' : "a person's token",
    outcome: broken ? 'stopped at validate' : event === 'pr' ? 'deployed and tested' : 'deployed',
    ok: !broken,
  }
}

export function code(event: Event, auth: Auth): string[] {
  const target = event === 'pr' ? 'dev' : 'prod'
  const head =
    auth === 'oidc'
      ? [
          'permissions:',
          '  id-token: write',
          'env:',
          '  DATABRICKS_AUTH_TYPE:',
          '    github-oidc',
          '  DATABRICKS_HOST:',
          '    ${{ vars.DATABRICKS_HOST }}',
          '  DATABRICKS_CLIENT_ID:',
          '    ${{ vars.SP_CLIENT_ID }}',
        ]
      : [
          'env:',
          '  DATABRICKS_HOST:',
          '    ${{ vars.DATABRICKS_HOST }}',
          '  DATABRICKS_TOKEN:',
          '    ${{ secrets.ANA_PAT }}',
        ]
  return [
    ...head,
    `  DATABRICKS_BUNDLE_TARGET: ${target}`,
    'steps:',
    '- uses: actions/checkout@v4',
    '- uses: databricks/setup-cli@main',
    '- run: databricks bundle validate',
    '- run: databricks bundle deploy',
    ...(event === 'pr' ? ['- run: >-', '    databricks bundle run', '    orders_daily'] : []),
  ]
}

export function why(event: Event, broken: boolean, auth: Auth): string {
  const a =
    auth === 'oidc'
      ? 'GitHub proves who the workflow is with a short-lived OIDC token, so no Databricks secret is stored'
      : "A personal access token works, but it is a long-lived secret tied to one person's access"
  if (broken)
    return `validate finds the error in databricks.yml, so deploy and run never start and nothing changes. ${a}`
  if (event === 'pr')
    return `The pull request deploys to dev and runs the job as a test before anyone merges. ${a}`
  return `The merge to main deploys the same bundle to prod; the job then runs on its own schedule. ${a}`
}
