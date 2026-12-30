import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import K8sClusterRepair, { K8sControlPlaneDown, K8sNodeConditions } from './k8s-cluster-repair'
import K8sCrdOperator, { K8sConfigHash, K8sOperatorLoop } from './k8s-crd-operator'
import K8sUsageRequests, { K8sLogFiles } from './k8s-usage-requests'
import {
  better,
  CRD,
  FAULTS,
  logFiles,
  LOOKS,
  NODE_CPU,
  output,
  PROOF,
  REPAIRS,
  requested,
  USAGE,
  used,
  type CrdEvent,
  type RepairEvent,
  type UsageEvent,
} from './models/k8s-operations'

test('an object needs its kind, and the operator does the work', () => {
  const events: CrdEvent[] = (
    ['crd', 'operator', 'object', 'dropJob', 'dropOperator', 'dropCrd'] as const
  ).map((type) => ({ type }))
  for (const s of reachable(CRD, events)) {
    if (s.object) expect(s.crd).toBe(true)
    if (s.job) expect(s.object).toBe(true)
    if (s.crd && s.operator) expect(s.job).toBe(s.object)
    expect(toEnd(CRD, s)).toMatchObject({ crd: true, operator: true, object: true, job: true })
    for (const line of s.shell) expect(line.length, line).toBeLessThanOrEqual(36)
  }
})

describe('repair', () => {
  test('nothing is repaired without the proof, and Forward gets there', () => {
    const events: RepairEvent[] = [
      ...LOOKS.map((look) => ({ type: 'look', look }) as const),
      ...FAULTS.map((fault) => ({ type: 'repair', fault }) as const),
    ]
    for (const fault of FAULTS)
      for (const s of reachable(REPAIRS[fault], events)) {
        if (s.repaired) expect(s.seen).toContain(PROOF[fault])
        expect(toEnd(REPAIRS[fault], s).repaired).toBe(true)
      }
  })

  test('without an API server both kubectl commands are refused', () => {
    expect(output('apiserver', 'nodes', false)[1]).toBe('connection refused')
    expect(output('apiserver', 'system', false)[1]).toBe('connection refused')
    expect(output('apiserver', 'nodes', true)[1]).toContain('Ready')
  })
})

test('log rotation keeps five files and never loses the newest lines', () => {
  expect(logFiles(6)).toEqual([{ from: 0, to: 6 }])
  expect(logFiles(18)[0]).toEqual({ from: 10, to: 18 })
  for (const n of [6, 18, 30, 42, 54, 66]) {
    const files = logFiles(n)
    expect(files.length).toBeLessThanOrEqual(5)
    expect(files[0]?.to).toBe(n)
    expect(files.at(-1)?.from).toBe(Math.max(0, Math.ceil(n / 10) - 5) * 10)
  }
})

test('requests never pass the node, stay above the peak, and Forward places the pod', () => {
  const events: UsageEvent[] = [
    { type: 'create' },
    ...USAGE.initial.apps.map((a) => ({ type: 'right', app: a.id }) as const),
  ]
  for (const s of reachable(USAGE, events)) {
    for (const n of [0, 1, 2]) {
      expect(requested(s, n)).toBeLessThanOrEqual(NODE_CPU)
      expect(used(s, n)).toBeLessThanOrEqual(requested(s, n))
    }
    for (const a of s.apps) expect(better(a)).toBeGreaterThan(a.peak)
    expect(typeof toEnd(USAGE, s).fresh).toBe('number')
  }
  expect(USAGE.step(USAGE.initial, { type: 'create' })?.state.fresh).toBeNull()
})

describe('screens', () => {
  test('a repair by guess is refused', () => {
    render(<K8sClusterRepair />)
    fireEvent.click(screen.getByRole('button', { name: 'Turn swap off, restart the kubelet' }))
    expect(screen.getByText(/That is a guess so far/)).toBeInTheDocument()
  })

  test('no serious accessibility problems', async () => {
    const { container } = render(
      <>
        <K8sCrdOperator />
        <K8sConfigHash />
        <K8sOperatorLoop />
        <K8sClusterRepair />
        <K8sNodeConditions />
        <K8sControlPlaneDown />
        <K8sUsageRequests />
        <K8sLogFiles />
      </>,
    )
    expect(await seriousViolations(container)).toEqual([])
  })
})
