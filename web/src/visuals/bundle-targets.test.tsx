import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import BundleTargets, { Substitutions, TaskMerge, WarehouseLookup } from './bundle-targets'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { code, held, MACHINE, merged, YAML, type VarEvent } from './models/bundle-targets'

const value = (...events: VarEvent[]) =>
  playThrough(MACHINE, events.length ? run(MACHINE, events) : []).s.value

describe('bundle-targets model', () => {
  test('the first place with a value wins', () => {
    expect(value()).toBe('ci_tmp')
    expect(value({ type: 'set', place: 'cli' })).toBe('sandbox')
    const noEnv: VarEvent = { type: 'set', place: 'env' }
    expect(value(noEnv)).toBe('prod')
    expect(value(noEnv, { type: 'set', place: 'file' })).toBe('ana_dev')
    expect(value(noEnv, { type: 'target', target: 'dev' })).toBe('dev')
  })

  test('only prod gets the alert, and code fits', () => {
    const { s, asked } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(merged(s).map((f) => f.field)).toContain('on_failure')
    expect(merged({ ...s, target: 'test' }).map((f) => f.field)).not.toContain('on_failure')
    for (const line of [...YAML, ...code(s)]) expect(line.length).toBeLessThanOrEqual(34)
  })
})

test('an overrides file belongs to one target, and the command shows what is set', () => {
  const h = run(MACHINE, [
    { type: 'set', place: 'file' },
    { type: 'target', target: 'dev' },
  ])
  const { s } = stateOf(MACHINE, h)
  expect(held(s, 'file')).toBeNull()
  expect(code(s)).toEqual(['export BUNDLE_VAR_catalog=ci_tmp', 'databricks bundle deploy -t dev'])
  expect(code({ ...s, set: { cli: true, env: false } })[0]).toMatch(/ \\$/)
})

describe('bundle-targets visuals', () => {
  test('search the places', async () => {
    const user = userEvent.setup()
    const { container } = render(<BundleTargets />)
    await user.click(button('Remove BUNDLE_VAR_catalog'))
    await user.click(screen.getAllByRole('radio', { name: 'prod' })[1] as HTMLElement)
    await user.click(button('Lock in'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(place('Places, searched from the top').getByText('wins')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const sub = render(<Substitutions />)
    await user.click(radio('prod'))
    expect(sub.getByText('name: report_prod')).toBeInTheDocument()
    sub.unmount()
    const merge = render(<TaskMerge />)
    expect(merge.getByText('8 workers')).toBeInTheDocument()
    merge.unmount()
    const lookup = render(<WarehouseLookup />)
    await user.click(radio('prod'))
    expect(place('prod workspace').getByText(/9c42be/)).toBeInTheDocument()
    expect(await seriousViolations(lookup.container)).toEqual([])
  })
})
