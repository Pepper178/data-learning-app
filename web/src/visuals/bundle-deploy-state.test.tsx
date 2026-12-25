import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import BundleDeployState, { BundlePaths, ProdChecks, ResourceKinds } from './bundle-deploy-state'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { MACHINE, tracked, type BundleEvent } from './models/bundle-deploy-state'

const after = (...events: BundleEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s
const deploy: BundleEvent = { type: 'deploy' }
const ids = (...events: BundleEvent[]) => after(...events).jobs.map((j) => `${j.id}:${j.key}`)

describe('bundle-deploy-state model', () => {
  test('Forward creates, updates in place, adds, then deletes', () => {
    const { s, asked } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.jobs).toMatchObject([{ id: 101, key: 'orders_daily', rev: 2 }])
    expect(tracked(s)).toHaveLength(1)
  })

  test('a renamed key is a delete and a create', () => {
    expect(ids(deploy, { type: 'rename' }, deploy)).toEqual(['102:orders_etl'])
  })

  test('another bundle name or target leaves the old job alone', () => {
    for (const type of ['name', 'target'] as const) {
      expect(ids(deploy, { type }, deploy)).toEqual(['101:orders_daily', '102:orders_daily'])
      expect(ids(deploy, { type }, deploy, { type: 'destroy' })).toEqual(['101:orders_daily'])
    }
  })
})

describe('bundle-deploy-state: notes stay true', () => {
  const last = (...events: BundleEvent[]) => run(MACHINE, events).at(-1)?.note ?? ''
  test('edits before the first deploy do not speak of deployed jobs', () => {
    expect(last({ type: 'rename' })).not.toMatch(/state only knows/)
    expect(last({ type: 'report' }, { type: 'report' })).not.toMatch(/still in the workspace/)
    expect(last({ type: 'deploy' }, { type: 'rename' })).toMatch(/state only knows orders_daily/)
  })
  test('a deploy that only deletes lists no new IDs', () => {
    const e: BundleEvent[] = [{ type: 'report' }, { type: 'deploy' }, { type: 'report' }]
    expect(last(...e, { type: 'deploy' })).toMatch(/The state now matches the YAML/)
  })
})

describe('bundle-deploy-state visuals', () => {
  test('deploy, add, remove', async () => {
    const user = userEvent.setup()
    const { container } = render(<BundleDeployState />)
    await user.click(button('bundle deploy'))
    await user.click(button('Add job report'))
    await user.click(button('bundle deploy'))
    await user.click(button('Delete job report'))
    await user.click(radio('Deletes it'))
    await user.click(button('Lock in'))
    await user.click(button('bundle deploy'))
    expect(place('Jobs in the workspace').queryByText(/report/)).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const kinds = render(<ResourceKinds />)
    await user.click(radio('schemas'))
    expect(kinds.getByText('a schema in Unity Catalog')).toBeInTheDocument()
    kinds.unmount()
    const paths = render(<BundlePaths />)
    await user.click(radio('ben'))
    expect(paths.getByText(/ben@example.com/)).toBeInTheDocument()
    paths.unmount()
    const prod = render(<ProdChecks />)
    expect(prod.getByText('refused')).toBeInTheDocument()
    expect(await seriousViolations(prod.container)).toEqual([])
  })
})
