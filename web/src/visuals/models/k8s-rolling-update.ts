// A rolling update of 4 replicas. Each step: pods created in the step before become
// Ready (unless the new version fails readiness), old pods are removed while enough
// pods stay Ready, then new pods are created up to the surge limit.
export const REPLICAS = 4

export interface Rollout {
  old: number
  newReady: number
  newNotReady: number
}

export function steps(
  maxSurge: number,
  maxUnavailable: number,
  fail: boolean,
  max = 10,
): Rollout[] {
  let s: Rollout = { old: REPLICAS, newReady: 0, newNotReady: 0 }
  const out: Rollout[] = [s]
  for (let i = 0; i < max; i++) {
    let { old, newReady, newNotReady } = s
    if (!fail) {
      newReady += newNotReady
      newNotReady = 0
    }
    const minReady = REPLICAS - maxUnavailable
    const removable = Math.max(0, old + newReady - minReady)
    old -= Math.min(old, removable)
    const total = old + newReady + newNotReady
    const create = Math.max(
      0,
      Math.min(REPLICAS + maxSurge - total, REPLICAS - newReady - newNotReady),
    )
    newNotReady += create
    const next = { old, newReady, newNotReady }
    out.push(next)
    if (JSON.stringify(next) === JSON.stringify(s)) break
    s = next
    if (old === 0 && newReady === REPLICAS) break
  }
  return out
}

export function serving(r: Rollout): number {
  return r.old + r.newReady
}
