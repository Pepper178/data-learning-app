import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import AbacTagPolicies, { HandAndPolicy, PolicyReaders, PolicyRights } from './abac-tag-policies'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { code, MACHINE, matching, result, type AbacEvent } from './models/abac-tag-policies'

const EVENTS: AbacEvent[] = [
  { type: 'reader', reader: 'admin' },
  { type: 'reader', reader: 'analyst' },
  { type: 'tag', table: 'customers' },
  { type: 'tag', table: 'signups' },
  { type: 'create' },
  { type: 'policy', policy: 'catalog' },
  { type: 'policy', policy: 'schema' },
]

describe('abac-tag-policies model', () => {
  test('every state: admins see raw, untagged is raw, two masks block', () => {
    for (const state of reachable(MACHINE, [...EVENTS, { type: 'predict', value: null }])) {
      const { s } = state
      for (const t of ['customers', 'signups', 'staff'] as const) {
        if (s.reader === 'admin' || !s.tags[t]) expect(result(s, t)).toBe('raw')
        expect(result(s, t) === 'error').toBe(matching(s, t).length === 2)
      }
      expect(result(s, 'staff')).not.toBe('hash')
      for (const line of code(s)) expect(line.length).toBeLessThanOrEqual(34)
      toEnd(MACHINE, state, { type: 'predict', value: null })
    }
  })

  test('Forward asks once and ends blocked in crm, masked in hr', () => {
    const { s, asked } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect([result(s, 'customers'), result(s, 'signups'), result(s, 'staff')]).toEqual([
      'error',
      'error',
      'stars',
    ])
  })
})

test('an admin is not asked what an analyst would see', () => {
  const s = run(MACHINE, [
    { type: 'reader', reader: 'admin' },
    { type: 'tag', table: 'customers' },
    { type: 'policy', policy: 'catalog' },
  ])
  expect(stateOf(MACHINE, s).question).toBeNull()
})

describe('abac-tag-policies visuals', () => {
  test('a new table is covered once tagged', async () => {
    const user = userEvent.setup()
    const { container } = render(<AbacTagPolicies />)
    await user.click(button('Add catalog policy'))
    await user.click(button('Create table signups'))
    expect(place('main.crm').getAllByText('kim@x.io')).toHaveLength(2)
    await user.click(button('Tag signups'))
    expect(place('main.hr').getByText('***')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const readers = render(<PolicyReaders />)
    await user.click(radio('Admin'))
    expect(readers.getByText('kim@x.io')).toBeInTheDocument()
    readers.unmount()
    const rights = render(<PolicyRights />)
    expect(rights.getByText(/^Still needed: MANAGE/)).toBeInTheDocument()
    rights.unmount()
    const both = render(<HandAndPolicy />)
    await user.click(button('SET MASK by hand'))
    await user.click(button('Add the ABAC policy'))
    expect(place('SELECT email').getByText('blocked')).toBeInTheDocument()
    expect(await seriousViolations(both.container)).toEqual([])
  })
})
