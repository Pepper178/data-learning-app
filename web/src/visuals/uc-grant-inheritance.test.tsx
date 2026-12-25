import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { canRead, code, MACHINE, type GrantEvent } from './models/uc-grant-inheritance'
import UcGrantInheritance, { GrantFlow, TaskNeeds, TwoGroups } from './uc-grant-inheritance'

const after = (...events: GrantEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const schema: GrantEvent = { type: 'grant', priv: 'USE SCHEMA', level: 'schema' }

describe('uc-grant-inheritance model', () => {
  test('Forward asks once and stops at the missing USE SCHEMA', () => {
    expect(playThrough(MACHINE)).toMatchObject({ asked: 1, s: { result: 'denied', at: 3 } })
    const ok = playThrough(MACHINE, run(MACHINE, [schema]))
    expect(ok).toMatchObject({ asked: 1, s: { result: 'allowed' } })
  })

  test('a table grant does not cover a later table, a schema grant does', () => {
    const table = after(schema, { type: 'create' })
    expect([canRead(table, 'orders'), canRead(table, 'returns')]).toEqual([true, false])
    const wide = after(
      schema,
      { type: 'create' },
      { type: 'grant', priv: 'SELECT', level: 'schema' },
    )
    expect(canRead(wide, 'returns')).toBe(true)
  })

  test('REVOKE only removes the grant where it was given; no group, no access', () => {
    const s = after(
      schema,
      { type: 'grant', priv: 'SELECT', level: 'schema' },
      { type: 'revoke', priv: 'SELECT', level: 'table' },
    )
    expect(canRead(s, 'orders')).toBe(true)
    expect(canRead(after(schema, { type: 'member' }), 'orders')).toBe(false)
    for (const line of code(s).lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

test('for a user outside the group the note does not say that no grant exists', () => {
  const h = run(MACHINE, [{ type: 'member' }, { type: 'walk' }, { type: 'walk' }])
  expect(h.at(-1)?.note).toMatch(/none of them is for Mai/)
})

describe('uc-grant-inheritance visuals', () => {
  test('refused, then granted', async () => {
    const user = userEvent.setup()
    const { container } = render(<UcGrantInheritance />)
    await user.click(radio('Refused'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    expect(screen.getByText(/The question was/)).toBeInTheDocument()
    expect(place('schema main.sales').getByText('USE SCHEMA missing')).toBeInTheDocument()
    await user.click(button('GRANT'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(place('table main.sales.orders').getByText('SELECT ok')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const needs = render(<TaskNeeds />)
    await user.click(radio('Add rows'))
    expect(needs.getByText('MODIFY')).toBeInTheDocument()
    needs.unmount()
    const flow = render(<GrantFlow />)
    await user.click(button('GRANT on catalog main'))
    await user.click(button('Create schema hr'))
    expect(place('main.hr').getByText('SELECT')).toBeInTheDocument()
    flow.unmount()
    const two = render(<TwoGroups />)
    await user.click(button('REVOKE from analysts'))
    expect(place('Rosa, in both groups').getByText('can read')).toBeInTheDocument()
    await user.click(button('REVOKE from auditors'))
    expect(place('Rosa, in both groups').getByText('refused')).toBeInTheDocument()
    expect(await seriousViolations(two.container)).toEqual([])
  })
})
