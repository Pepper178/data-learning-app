// One bundle, three targets. From the Databricks docs: mode development prefixes names with
// "[dev <short name>]" and pauses schedules; targets inherit what they do not set and may
// override variables; mode production with run_as runs as a service principal; --var beats
// every other way of setting a variable.
export type Target = 'dev' | 'test' | 'prod'

export interface Deployed {
  name: string
  schedule: 'paused' | 'active'
  catalog: string
  runsAs: string
  folder: string
}

export function deployed(t: Target, cliVar: boolean): Deployed {
  const catalog = cliVar ? 'sandbox' : t
  if (t === 'dev')
    return {
      name: '[dev ana] orders_daily',
      schedule: 'paused',
      catalog,
      runsAs: 'ana',
      folder: "ana's .bundle/orders/dev",
    }
  if (t === 'test')
    return {
      name: 'orders_daily',
      schedule: 'active',
      catalog,
      runsAs: 'ana',
      folder: "ana's .bundle/orders/test",
    }
  return {
    name: 'orders_daily',
    schedule: 'active',
    catalog,
    runsAs: 'sp1',
    folder: "deployer's .bundle/orders/prod",
  }
}

export const CODE = [
  'bundle:',
  '  name: orders',
  'variables:',
  '  catalog:',
  '    default: dev',
  'resources:',
  '  jobs:',
  '    orders_daily:',
  '      name: orders_daily',
  '      schedule:',
  '        quartz_cron_expression:',
  '          "0 0 5 * * ?"',
  '        timezone_id: UTC',
  'targets:',
  '  dev:',
  '    mode: development',
  '    default: true',
  '  test:',
  '    variables:',
  '      catalog: test',
  '  prod:',
  '    mode: production',
  '    variables:',
  '      catalog: prod',
  '    run_as:',
  '      service_principal_name: sp1',
]

export function focusLine(t: Target): number {
  if (t === 'dev') return 15
  if (t === 'test') return 19
  return 21
}

export function command(t: Target, cliVar: boolean): string {
  return `databricks bundle deploy -t ${t}${cliVar ? ' --var="catalog=sandbox"' : ''}`
}

export function why(t: Target, cliVar: boolean): string {
  const v = cliVar
    ? '. --var sets catalog to sandbox, which beats the target value and the default'
    : ''
  if (t === 'dev')
    return `Development mode adds the [dev ana] prefix and pauses the schedule, so a test deploy never runs on its own. catalog keeps its default, dev${v}`
  if (t === 'test')
    return `test sets no mode, so the name and schedule come from resources as written. Its variables block sets catalog to test${v}`
  return `Production mode checks the setup, and run_as makes the job run as the service principal sp1, not as the person who deployed it. catalog is prod${v}`
}
