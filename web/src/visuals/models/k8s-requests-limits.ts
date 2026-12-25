// One node with 48 GiB of memory; the kubelet evicts pods when use passes 46 GiB.
// postgres: requests = limits = 16Gi (Guaranteed), uses 14 GiB.
// Two Spark executors: request 8Gi, limit 12Gi (Burstable); use is the slider.
// A notebook with no requests or limits (BestEffort) uses 14 GiB.
export const NODE_GIB = 48
export const EVICT_AT = 46
export const EXEC_REQUEST = 8
export const EXEC_LIMIT = 12
const PG = 14
const NOTEBOOK = 14

export type State = 'Running' | 'OOMKilled' | 'Evicted'

export interface Node {
  postgres: State
  executors: State
  notebook: State
  usedGib: number
}

export function pack(execUse: number): Node {
  const executors: State = execUse > EXEC_LIMIT ? 'OOMKilled' : 'Running'
  let used = PG + (executors === 'Running' ? 2 * execUse : 0) + NOTEBOOK
  let notebook: State = 'Running'
  if (used > EVICT_AT) {
    notebook = 'Evicted'
    used -= NOTEBOOK
  }
  return { postgres: 'Running', executors, notebook, usedGib: used }
}

export function note(n: Node, execUse: number): string {
  if (n.executors === 'OOMKilled')
    return `Each executor wants ${execUse} GiB, above its 12Gi limit: the kernel kills it (exit 137), whatever the node has free.`
  if (n.notebook === 'Evicted')
    return 'Node memory passed the eviction threshold. The BestEffort notebook goes first; Guaranteed Postgres is safe.'
  if (execUse <= EXEC_REQUEST) return 'Everything fits. Each executor stays within its 8Gi request.'
  return 'Everything fits. Executors use more than their 8Gi request but stay under the 12Gi limit.'
}
