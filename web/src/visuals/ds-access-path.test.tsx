import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsAccessPath, {
  DsGroupRights,
  DsPgHba,
  DsPolicyMatch,
  DsSecretRoles,
  DsTokenChecks,
} from './ds-access-path'
import { run, stateOf } from './kit/sim'
import {
  code,
  currentLines,
  machine,
  type AccessEvent,
  type Action,
  type Setup,
  type Who,
} from './models/ds-access-path'
import { decidingLine, HBA, POLICY, TOKENS } from './models/ds-identity-views'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = AccessEvent | PredictEvent
const SKIP: Event = { type: 'predict', value: null }
const WHO: Who[] = ['analyst', 'engineer', 'metabase', 'dbt']
const ACTIONS: Action[] = ['read-rpt', 'read-marts', 'write-marts']

function send(setup: Setup, ...before: AccessEvent['type'][]) {
  const m = machine(setup)
  let state = m.initial
  for (const type of [...before, 'send', 'check', 'check', 'check'] as const)
    state = m.step(state, { type })?.state ?? state
  return state.s
}

describe('ds-access-path model', () => {
  test('who may do what', () => {
    const allowed = WHO.map((who) =>
      ACTIONS.filter((action) => send({ who, action, usual: true }).status === 'allowed'),
    )
    expect(allowed).toEqual([
      ['read-rpt'],
      ['read-rpt', 'read-marts'],
      ['read-rpt'],
      ['read-rpt', 'read-marts', 'write-marts'],
    ])
  })

  test('each check can stop a request', () => {
    const ok: Setup = { who: 'engineer', action: 'read-marts', usual: true }
    expect(send({ ...ok, usual: false })).toMatchObject({ status: 'denied', at: 0 })
    expect(send(ok, 'ldap')).toMatchObject({ status: 'denied', at: 1 })
    expect(send({ ...ok, action: 'write-marts' })).toMatchObject({ status: 'denied', at: 2 })
  })

  test('only a policy in Git survives the sync', () => {
    const setup: Setup = { who: 'analyst', action: 'read-marts', usual: true }
    expect(send(setup, 'grant').status).toBe('allowed')
    expect(send(setup, 'grant', 'sync').status).toBe('denied')
    expect(send(setup, 'merge').status).toBe('denied')
    expect(send(setup, 'merge', 'sync', 'sync').status).toBe('allowed')
  })

  test('holds in every reachable state', () => {
    const events: Event[] = (['send', 'check', 'ldap', 'grant', 'merge', 'sync'] as const).map(
      (type) => ({ type }),
    )
    for (const who of WHO)
      for (const action of ACTIONS)
        for (const usual of [true, false]) {
          const setup = { who, action, usual }
          const m = machine(setup)
          for (const state of reachable(m, [...events, SKIP])) {
            const { s, question: q } = state
            if (s.status === 'allowed') expect([s.at, usual]).toEqual([2, true])
            if (q) expect(q.options).toContain(q.answer)
            toEnd(m, state, SKIP)
            for (const line of code(setup, s)) expect(line.length).toBeLessThanOrEqual(34)
          }
        }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))

test('ds-access-path: a grant in the UI works until the sync', () => {
  render(<DsAccessPath />)
  click('Forward')
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  pick('Stopped at the login')
  click('Lock in')
  for (let i = 0; i < 3; i++) click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('Result: Stopped by Ranger.')
  for (let i = 0; i < 5; i++) click('Forward')
  expect(region('StarRocks tables').getByText('runs')).toBeInTheDocument()
  for (let i = 0; i < 5; i++) click('Forward')
  expect(region('Ranger policies').getByText('denied')).toBeInTheDocument()
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
})

test('ds-access-path: a service account has no person to remove from LDAP', () => {
  render(<DsAccessPath />)
  pick('dbt')
  expect(button('Remove the person from LDAP')).toHaveAttribute('aria-disabled', 'true')
  expect(region('Login').getByText('service account dbt')).toBeInTheDocument()
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-group-rights', DsGroupRights],
    ['ds-token-checks', DsTokenChecks],
    ['ds-policy-match', DsPolicyMatch],
    ['ds-secret-roles', DsSecretRoles],
    ['ds-pg-hba', DsPgHba],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('an old group keeps its rights until it is left', () => {
    render(<DsGroupRights />)
    click('Join data-engineers')
    expect(region('StarRocks lets Ana').getByText('read rpt')).toBeInTheDocument()
    click('Leave analysts')
    expect(region('StarRocks lets Ana').queryByText('read rpt')).toBeNull()
  })

  test('a namespace gets only its own secret', () => {
    render(<DsSecretRoles />)
    click('Ask for starrocks/root')
    expect(region('Namespace metabase').getByText('permission denied')).toBeInTheDocument()
    click('Ask from starrocks')
    click('Ask for starrocks/root')
    expect(region('Namespace starrocks').getByText('copied')).toBeInTheDocument()
  })

  test('the policy allows one combination only', () => {
    render(<DsPolicyMatch />)
    expect(screen.getByText('Allowed.')).toBeInTheDocument()
    pick('insert')
    expect(screen.getByText(/No match: access\./)).toBeInTheDocument()
  })

  test('the deciding pg_hba line', () => {
    expect(decidingLine('polaris', true)).toBe(1)
    expect(decidingLine('reader', true)).toBe(2)
    expect(decidingLine('curious', true)).toBe(3)
    expect(decidingLine('polaris', false)).toBe(3)
    const lines = [...HBA, ...POLICY, ...Object.values(TOKENS).flatMap((t) => t.lines)]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

describe('ds-access-path: rules changed out of order', () => {
  const setup: Setup = { who: 'analyst', action: 'read-marts', usual: true }
  const events = (...types: AccessEvent['type'][]) => types.map((type) => ({ type }))

  test('a merge after a grant in the UI says that Ranger already has the policy', () => {
    const note = run(machine(setup), events('grant', 'merge')).at(-1)?.note
    expect(note).toMatch(/Ranger already has it/)
  })

  test('a deleted policy is not marked as "no match" for a request that ran', () => {
    const m = machine(setup)
    const ran = run(m, events('grant', 'send', 'check', 'check', 'check', 'sync'))
    const { s } = stateOf(m, ran)
    expect(s.status).toBe('allowed')
    expect(currentLines(setup, s)).toEqual([])
  })
})
