import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sNetworkPolicy, {
  K8sDefaultDeny,
  K8sPolicyEnforced,
  K8sPolicyFrom,
  K8sPolicyTypes,
} from './k8s-network-policy'
import { send, stateOf } from './kit/sim'
import {
  connect,
  CONNECTIONS,
  connects,
  MACHINE,
  POLICIES,
  POLICY_IDS,
  postgresAccepts,
  type ConnectionId,
  type PolicyId,
} from './models/k8s-network-policy'
import { CLIENTS, FROM_YAML, mayEnter, types } from './models/k8s-policy-views'

const rules = (...on: PolicyId[]) => ({ on, enforced: true })
const IDS = Object.keys(CONNECTIONS) as ConnectionId[]
/** All 32 combinations of the five policies. */
const COMBINATIONS = Array.from({ length: 2 ** POLICY_IDS.length }, (_, bits) =>
  POLICY_IDS.filter((_, i) => bits & (1 << i)),
)

describe('k8s-network-policy model', () => {
  // E1 of the audit: the allow rule selects postgres, and that alone closes it to all others.
  test('an allow policy alone isolates postgres', () => {
    const only = rules('postgres-from-airflow')
    expect(connects(only, 'airflow-postgres')).toBe(true)
    expect(connects(only, 'notebook-postgres')).toBe(false)
    expect(postgresAccepts(only)).toBe('airflow-worker')
  })

  test('policies add up: an allow policy never closes what its own direction had opened', () => {
    for (const on of COMBINATIONS)
      for (const extra of POLICY_IDS.filter((id) => !on.includes(id)))
        for (const id of IDS) {
          const isolatedBefore = ['Ingress', 'Egress'].every((d) =>
            on.some((p) => POLICIES[p].selects === null && POLICIES[p].direction === d),
          )
          // With both directions already closed for every pod, more policies only open.
          if (isolatedBefore && connects(rules(...on), id))
            expect(connects(rules(...on, extra), id)).toBe(true)
        }
  })

  test('both ends must allow it, and the name lookup comes first', () => {
    const closed: PolicyId[] = ['deny-all-ingress', 'deny-all-egress']
    const stopsAt = (...on: PolicyId[]) => {
      const checks = connect(rules(...on), 'airflow-postgres')
      return checks.at(-1)?.passed ? 0 : checks.length
    }
    expect(stopsAt(...closed, 'postgres-from-airflow', 'airflow-to-postgres')).toBe(1)
    expect(stopsAt(...closed, 'postgres-from-airflow', 'allow-dns')).toBe(2)
    expect(stopsAt(...closed, 'airflow-to-postgres', 'allow-dns')).toBe(3)
    expect(stopsAt(...POLICY_IDS)).toBe(0)
  })

  test('without enforcement everything connects', () => {
    for (const on of COMBINATIONS)
      for (const id of IDS) expect(connects({ on, enforced: false }, id)).toBe(true)
  })

  test('the note of a new policy is true for every combination', () => {
    for (const on of COMBINATIONS)
      for (const enforced of [true, false])
        for (const policy of POLICY_IDS) {
          const before = { s: { on, enforced, shown: null, tried: [] }, question: null }
          const note = MACHINE.step(before, { type: 'toggle', policy })?.note ?? ''
          expect(note).not.toMatch(/nobody may enter them now/)
          expect(note.includes('nothing changes for the pods')).toBe(!enforced)
        }
  })

  test('Forward ends with airflow in, the notebook out, and one prediction', () => {
    let history = send(MACHINE, [], { type: 'try', connection: 'airflow-postgres' })
    for (let i = 0; i < 30; i++)
      history = send(
        MACHINE,
        history,
        MACHINE.next(stateOf(MACHINE, history)) ?? { type: 'predict', value: null },
      )
    const { s, question } = stateOf(MACHINE, history)
    expect(s.on).toEqual(POLICY_IDS)
    expect(connects(s, 'airflow-postgres')).toBe(true)
    expect(connects(s, 'notebook-postgres')).toBe(false)
    expect(question).toMatchObject({ answer: 'The name lookup fails', revealed: true })
  })

  test('the manifests fit the panel', () => {
    for (const line of [
      ...Object.values(POLICIES).flatMap((p) => p.yaml),
      ...Object.values(FROM_YAML).flat(),
    ])
      expect(line.length, line).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('one entry needs both matches, two entries need one', () => {
    const inside = (from: Parameters<typeof mayEnter>[0]) =>
      CLIENTS.filter((c) => mayEnter(from, c)).length
    expect([inside('pod'), inside('namespace'), inside('both'), inside('either')]).toEqual([
      1, 2, 1, 3,
    ])
  })

  test('Ingress is assumed unless policyTypes says otherwise', () => {
    expect(types({ egressRules: true, policyTypes: false })).toEqual({
      ingress: true,
      egress: true,
    })
    expect(types({ egressRules: true, policyTypes: true })).toEqual({
      ingress: false,
      egress: true,
    })
    expect(types({ egressRules: false, policyTypes: false }).egress).toBe(false)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-network-policy visuals', () => {
  test('one allow policy lets airflow in and keeps the notebook out', async () => {
    const { container } = render(<K8sNetworkPolicy />)
    press('Apply postgres-from-airflow', 'airflow-worker to postgres')
    expect(place('Connection').getByText('connected')).toBeInTheDocument()
    press('notebook to postgres')
    expect(place('Connection').getByText('blocked')).toBeInTheDocument()
    expect(place('Connection').getByText('3. Enter postgres', { exact: false })).toBeInTheDocument()
    press('Use one without policies', 'notebook to postgres')
    expect(place('postgres').getByText('not enforced')).toBeInTheDocument()
    expect(screen.queryByText('only what they allow')).toBeNull()
    expect(place('Connection').getByText('connected')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-policy-enforced: Flannel stores the policy and filters nothing', async () => {
    const { container } = render(<K8sPolicyEnforced />)
    press('Policy redis-from-cart')
    expect(screen.getByText('times out')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Flannel alone' }))
    expect(screen.getByText('connects')).toBeInTheDocument()
    expect(place('etcd').getByText(/redis-from-cart/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-policy-from: the choice changes who may enter', async () => {
    const { container } = render(<K8sPolicyFrom />)
    expect(screen.getAllByText('may enter')).toHaveLength(1)
    fireEvent.click(screen.getByRole('radio', { name: 'Both, two entries' }))
    expect(screen.getAllByText('may enter')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-default-deny: a new pod is open until there is a default', async () => {
    const { container } = render(<K8sDefaultDeny />)
    press('Deploy superset')
    expect(screen.getByText('every pod in the cluster')).toBeInTheDocument()
    press('Apply deny-all-ingress')
    expect(screen.getByText('nobody')).toBeInTheDocument()
    expect(screen.getByText('only metabase')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-policy-types: naming the type keeps incoming traffic open', async () => {
    const { container } = render(<K8sPolicyTypes />)
    expect(screen.getByText('closed: no ingress rule')).toBeInTheDocument()
    press('policyTypes: [Egress]')
    expect(screen.getByText('open, not selected')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
