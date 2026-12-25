import { describe, expect, test } from 'vitest'

import { run as syncWaves } from './argocd-sync-waves'
import { simulate as replication } from './ds-replication-lag'
import { loop } from './gitops-reconcile-loop'
import { rollback } from './gitops-rollback'

// Facts the visuals must keep right, whatever the controls say.

describe('gitops-rollback', () => {
  test('without automated sync a revert fixes Git but not the cluster', () => {
    const r = rollback({ undo: 'revert', autoSync: false })
    expect(r.moments.map((m) => m.status)).toEqual([
      'Synced',
      'OutOfSync',
      'OutOfSync',
      'OutOfSync',
    ])
    expect(r.goodAtEnd).toBe(false)
    expect(rollback({ undo: 'revert', autoSync: true }).goodAtEnd).toBe(true)
  })
})

describe('gitops-reconcile-loop', () => {
  test('manual sync ends with two resources that differ: the Deployment and the ConfigMap', () => {
    expect(loop({ mode: 'manual', selfHeal: false, prune: false }).drift).toBe(2)
  })
})

describe('argocd-sync-waves', () => {
  test('Airflow never starts behind a sealed Vault', () => {
    expect(syncWaves({ childHealth: false, vaultUnsealed: false }).airflowStart).toBe('never')
    expect(syncWaves({ childHealth: true, vaultUnsealed: false }).airflowStart).toBe('never')
    expect(syncWaves({ childHealth: false, vaultUnsealed: true }).airflowStart).toBe('too early')
    expect(syncWaves({ childHealth: true, vaultUnsealed: true }).airflowStart).toBe('in order')
  })
})

describe('ds-replication-lag', () => {
  test('a replica that is down returns an error, not an old value', () => {
    const r = replication({ mode: 'async', readFrom: 'replica', event: 'replica-down' })
    expect(r.read).toBe('error')
  })
})
