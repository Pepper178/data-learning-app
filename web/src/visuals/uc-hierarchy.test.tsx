import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { MACHINE, target, type NameEvent } from './models/uc-hierarchy'
import UcHierarchy, { CatalogBinding, GroupMembers, VolumePathParts } from './uc-hierarchy'

const at = (...events: NameEvent[]) => target(stateOf(MACHINE, run(MACHINE, events)).s)

describe('uc-hierarchy model', () => {
  test('missing parts come from the session', () => {
    expect(at()).toBe('main.sales.orders')
    expect(at({ type: 'catalog', catalog: 'dev' })).toBe('Not found')
    expect(at({ type: 'catalog', catalog: 'dev' }, { type: 'schema', schema: 'sales' })).toBe(
      'dev.sales.orders',
    )
    expect(at({ type: 'catalog', catalog: 'dev' }, { type: 'name', name: 'sales.orders' })).toBe(
      'dev.sales.orders',
    )
  })

  test('Forward asks once and ends, found or not', () => {
    expect(playThrough(MACHINE)).toMatchObject({ asked: 1, s: { found: true, at: 4 } })
    const lost = run(MACHINE, [
      { type: 'catalog', catalog: 'dev' },
      { type: 'name', name: 'hr.staff' },
    ])
    expect(playThrough(MACHINE, lost)).toMatchObject({ asked: 1, s: { found: false, at: 3 } })
  })
})

test('USE CATALOG of the current catalog still resets the schema', () => {
  const h = run(MACHINE, [{ type: 'catalog', catalog: 'main' }])
  expect(stateOf(MACHINE, h).s).toMatchObject({ catalog: 'main', schema: 'default' })
})

describe('uc-hierarchy visuals', () => {
  test('look a name up and open the tree', async () => {
    const user = userEvent.setup()
    const { container, getByRole } = render(<UcHierarchy />)
    await user.click(getByRole('button', { name: /catalog dev$/ }))
    await user.click(screen.getAllByRole('radio', { name: 'main.sales.orders' })[1] as HTMLElement)
    await user.click(button('Lock in'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(place('Full name').getByText('found')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const path = render(<VolumePathParts />)
    await user.click(radio('landing'))
    expect(path.getByText(/^The volume/)).toBeInTheDocument()
    path.unmount()
    const groups = render(<GroupMembers />)
    await user.click(button('Remove Lan'))
    expect(place('Not in the group').getAllByText('no access')).toHaveLength(2)
    groups.unmount()
    const binding = render(<CatalogBinding />)
    await user.click(radio('Only ws-prod'))
    expect(place('Workspace ws-dev').getByText('not reachable')).toBeInTheDocument()
    expect(await seriousViolations(binding.container)).toEqual([])
  })
})
