import { describe, expect, test } from 'vitest'

import { CODE as TIMETABLES } from './airflow-data-intervals'
import { BYTES, note as xcomNote } from './airflow-xcom-size'
import { run as syncWaves } from './argocd-sync-waves'
import { simulate as replication } from './ds-replication-lag'
import { loop } from './gitops-reconcile-loop'
import { rollback } from './gitops-rollback'
import {
  connections,
  note as policyNote,
  postgresOpenTo,
  type Policies,
} from './k8s-network-policy'
import { note as limitsNote, pack } from './k8s-requests-limits'
import { dagState, STEPS as DAG_STEPS } from './spark-job-dag'
import { CORE_STEPS, HEAP_STEPS_GB, memory, RESERVED_GB } from './spark-memory-spill'
import { run as stream } from './spark-watermark'

// Facts the visuals must keep right, whatever the controls say.

describe('k8s-network-policy', () => {
  const p: Policies = { enforced: true, denyIngress: false, allowAirflowPg: false, egress: 'open' }

  test('an allow policy alone isolates postgres', () => {
    const only = { ...p, allowAirflowPg: true }
    const allowed = Object.fromEntries(connections(only).map((c) => [c.name, c.allowed]))
    expect(allowed['airflow-worker → postgres:5432']).toBe(true)
    expect(allowed['notebook → postgres:5432']).toBe(false)
    expect(postgresOpenTo(only)).toBe('airflow only')
  })

  test('the note never claims there is no policy while one selects the pods', () => {
    expect(policyNote(p)).toMatch(/No policy selects/)
    expect(policyNote({ ...p, egress: 'cluster-dns' })).not.toMatch(/No policy selects/)
    expect(policyNote({ ...p, allowAirflowPg: true })).not.toMatch(/No policy selects/)
  })
})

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

describe('airflow', () => {
  test('timetable classes get their required timezone', () => {
    expect(TIMETABLES['cron-interval']).toContain('timezone=')
    expect(TIMETABLES['data-interval']).toContain('timezone=')
  })

  test('every XCom in the example fits one Postgres JSONB string', () => {
    for (const bytes of Object.values(BYTES)) expect(bytes).toBeLessThan(268_435_455)
    expect(xcomNote('rows')).toContain('4.8 GB a day')
  })
})

describe('spark-job-dag', () => {
  test('the code is valid Python at every step: no line starts with a dot outside brackets', () => {
    for (let step = 0; step < DAG_STEPS; step++) {
      let open = 0
      for (const line of dagState(step).code.join('\n').split('\n')) {
        if (open === 0) expect(line).toMatch(/^\S/)
        if (open === 0) expect(line).not.toMatch(/^\./)
        open += (line.match(/\(/g) ?? []).length - (line.match(/\)/g) ?? []).length
      }
      expect(open).toBe(0)
    }
  })
})

describe('k8s-requests-limits', () => {
  test('executors are above their request only when they use more than 8 GiB', () => {
    expect(limitsNote(pack(8), 8)).not.toMatch(/more than their 8Gi request/)
    expect(limitsNote(pack(9), 9)).toMatch(/more than their 8Gi request/)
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

describe('spark-memory-spill', () => {
  test('the parts of the heap bar add up to the heap', () => {
    for (const heap of HEAP_STEPS_GB)
      for (const cores of CORE_STEPS)
        for (const cached of [false, true]) {
          const m = memory(heap, cores, cached)
          expect(m.free).toBeGreaterThanOrEqual(0)
          expect(RESERVED_GB + m.user + m.cachedKept + m.execution + m.free).toBeCloseTo(heap)
        }
  })
})

describe('spark-watermark', () => {
  test('matches the batches of the same query on Spark 4.3.0', () => {
    // Printed by a real run: dropped so far, windows in state, windows written by the batch.
    const real = [
      [0, 1, []],
      [0, 2, []],
      [0, 3, [['11:50–12:00', 1]]],
      [1, 2, [['12:00–12:10', 3]]],
      [1, 3, []],
      [1, 2, [['12:10–12:20', 1]]],
    ]
    const model = real.map((_, b) => {
      const s = stream(b, true)
      return [s.dropped, s.state.length, s.emitted.map((w) => [w.window, w.count])]
    })
    expect(model).toEqual(real)
  })
})
