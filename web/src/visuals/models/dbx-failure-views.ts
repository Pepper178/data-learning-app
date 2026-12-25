// Worked examples for the common failures lesson.
// Termination reason codes (TerminationReasonCode in the Clusters API):
// https://github.com/databricks/databricks-sdk-py/blob/main/databricks/sdk/service/compute.py
// Library precedence: https://docs.databricks.com/aws/en/libraries/
// Spill and out of memory depend on much more than size; the limits here are an example.
export type Reason = 'script' | 'stockout' | 'tunnel'

export const REASONS: Record<Reason, { label: string; code: string; next: string }> = {
  script: {
    label: 'first',
    code: 'INIT_SCRIPT_FAILURE',
    next: 'A setup script failed. Read its log and fix the script.',
  },
  stockout: {
    label: 'second',
    code: 'CLOUD_PROVIDER_RESOURCE_STOCKOUT',
    next: 'The cloud has none of that machine left. Try another instance type or zone.',
  },
  tunnel: {
    label: 'third',
    code: 'NPIP_TUNNEL_SETUP_FAILURE',
    next: 'The machines could not set up their tunnel to the control plane. Check the network.',
  },
}

export function importedVersion(compute: boolean, notebook: boolean) {
  if (notebook) return { from: 'notebook', version: '2.33.0' }
  if (compute) return { from: 'compute', version: '2.32.3' }
  return { from: 'runtime', version: '2.31.0' }
}

export const TASK_MEMORY = 4

export const partitions = (hot: number) => [1, 1, hot, 1]

export function partitionFate(gb: number) {
  if (gb > TASK_MEMORY * 1.5) return 'out of memory'
  return gb > TASK_MEMORY / 2 ? 'spills' : 'fits'
}
