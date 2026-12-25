import { expect, test } from 'vitest'

import { loaders } from './loaders'
import { registry } from './registry'

test('every registered visual has a loader and a text alternative', () => {
  expect(Object.keys(loaders).sort()).toEqual(Object.keys(registry).sort())
  for (const entry of Object.values(registry)) {
    expect(entry.title.length).toBeGreaterThan(0)
    expect(entry.description.length).toBeGreaterThan(20)
  }
})

test('every loader resolves to a component', async () => {
  for (const load of Object.values(loaders)) {
    const mod = await load()
    expect(typeof mod.default).toBe('function')
  }
}, 30_000)
