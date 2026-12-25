import { describe, expect, test } from 'vitest'

import { run as syncWaves } from './argocd-sync-waves'
import { simulate as replication } from './ds-replication-lag'

// Facts the visuals must keep right, whatever the controls say.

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
