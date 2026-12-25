import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, place, radio } from './dbx-test-kit'
import {
  KustomizeConfigHash,
  KustomizeImageSwap,
  KustomizePatchTarget,
  KustomizePromotion,
  KustomizeSharedBase,
} from './kustomize-overlays'
import { builds, code } from './models/kustomize-overlays'
import {
  CONFIG,
  hits,
  OBJECTS,
  swapped,
  TARGETS,
  version,
  type ConfigEvent,
  type ConfigState,
} from './models/kustomize-views'

describe('kustomize models', () => {
  test('See: every step marks the line it is about, and the patch is valid', () => {
    const lines = code({ env: 'prod', generator: true }, false)
    // A patch that starts with "[" is read as JSON, so the YAML form needs a block.
    expect(lines).toContain('    patch: |')
    const marked = builds({ env: 'prod', generator: true }).map((b) => lines[b.line])
    expect(marked.slice(1, 4)).toEqual([
      '        value: 3',
      '  - {name: ghcr.io/acme/orders-api, newTag: 8a1b0c2}',
      '    literals: [LOG_LEVEL=warn]',
    ])
    const plain = code({ env: 'dev', generator: false }, false)
    expect(plain[builds({ env: 'dev', generator: false })[3]?.line ?? 0]).toContain('LOG_LEVEL')
  })

  // The same objects as `kubectl kustomize` changes for these targets.
  test('a target selects by every field it has', () => {
    const count = (id: keyof typeof TARGETS) =>
      OBJECTS.filter((o) => hits(TARGETS[id].target, o)).length
    expect([count('both'), count('one'), count('name')]).toEqual([2, 1, 2])
    expect(OBJECTS.some((o) => hits({ name: 'geo' }, o))).toBe(false)
  })

  test('an image entry changes every use of that image and no other', () => {
    expect(swapped('tag').map((i) => i.image)).toEqual([
      'geo-api:2.4.0',
      'geo-api:2.4.0',
      'log-shipper:1.4.1',
    ])
    expect(swapped('other').filter((i) => i.hit)).toHaveLength(1)
  })

  test('the pods need a rollout exactly when the name differs', () => {
    const events: ConfigEvent[] = [{ type: 'change' }, { type: 'back' }, { type: 'roll' }]
    for (const s of reachable<ConfigState, ConfigEvent>(CONFIG, events))
      expect(CONFIG.step(s, { type: 'roll' }) !== null).toBe(
        version(s.wanted).hash !== version(s.pods).hash,
      )
  })
})

const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))

describe('kustomize small views', () => {
  test('kustomize-shared-base', async () => {
    const { container } = render(<KustomizeSharedBase />)
    press('base: add a memory limit')
    expect(screen.getAllByText('limit 256Mi')).toHaveLength(2)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(place('Built for prod').getByText('replicas 4')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('kustomize-patch-target', async () => {
    const { container } = render(<KustomizePatchTarget />)
    fireEvent.click(radio('{name: geo-api}'))
    expect(screen.getAllByText('label team: geo added')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('kustomize-image-swap', async () => {
    const { container } = render(<KustomizeImageSwap />)
    fireEvent.click(radio('geo-api, digest'))
    expect(screen.getAllByText('geo-api@sha256:4d1f…')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('kustomize-config-hash', async () => {
    const { container } = render(<KustomizeConfigHash />)
    press('Set CACHE_MIN=10')
    expect(screen.getByText('being replaced')).toBeVisible()
    press('Rollout finishes')
    expect(place('Running pods').getByText('10')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('kustomize-promotion', async () => {
    const { container } = render(<KustomizePromotion />)
    expect(button('Promote dev to staging')).toHaveAttribute('aria-disabled', 'true')
    press('New build in dev', 'Promote dev to staging', 'Promote staging to prod')
    expect(screen.getAllByText('2.5.0')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })
})
