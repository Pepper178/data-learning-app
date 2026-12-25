import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import {
  DockerBuildContext,
  DockerBuildOutput,
  DockerCacheKey,
  DockerDeletedFile,
  DockerSharedLayers,
  DockerTagMoves,
} from './docker-layer-cache'
import {
  buildSeconds,
  cacheKeys,
  contextMb,
  diskMb,
  goBuild,
  imageLine,
  PATTERNS,
  STORE,
  stored,
  tagMachine,
  type StoreEvent,
  type TagEvent,
} from './models/docker-layer-views'

describe('small models', () => {
  test('every layer on the disk is used, and counted once', () => {
    const events: StoreEvent[] = (['pull', 'remove'] as const).flatMap((type) =>
      (['learn-api', 'learn-worker'] as const).map((image) => ({ type, image })),
    )
    for (const s of reachable(STORE, events)) {
      const layers = stored(s)
      expect(layers.every((l) => l.users.length > 0)).toBe(true)
      expect(new Set(layers.map((l) => l.id)).size).toBe(layers.length)
    }
    expect(diskMb({ images: ['learn-api', 'learn-worker'] })).toBe(360)
  })

  test('with a digest both servers always run the same image', () => {
    const events: TagEvent[] = [{ type: 'vm1' }, { type: 'vm2' }, { type: 'push' }]
    const differ = (ref: 'tag' | 'digest') =>
      reachable(tagMachine(ref), events).some((s) => s.vm1 && s.vm2 && s.vm1 !== s.vm2)
    expect(differ('digest')).toBe(false)
    expect(differ('tag')).toBe(true)
  })

  test('a new time alone never misses the cache; a miss is passed on', () => {
    const hits = (c: Parameters<typeof cacheKeys>[0]) => {
      const k = cacheKeys(c)
      return [k.copy.hit, k.run.hit]
    }
    expect(hits('touch')).toEqual([true, true])
    expect(hits('edit')).toEqual([false, false])
    expect(hits('run')).toEqual([true, false])
  })

  test('after the first step that runs, no step is cached', () => {
    for (const change of ['code', 'module', 'nothing'] as const) {
      const cached = goBuild(change).map((s) => s.cached)
      expect(cached.lastIndexOf(true)).toBeLessThan(
        cached.includes(false) ? cached.indexOf(false) : cached.length,
      )
    }
    expect([buildSeconds('code'), buildSeconds('module'), buildSeconds('nothing')]).toEqual([
      9.5, 47.6, 0,
    ])
  })

  test('sizes and lines', () => {
    expect(contextMb(new Set())).toBe(1537)
    expect(contextMb(new Set(PATTERNS))).toBe(2)
    for (const ref of ['tag', 'digest'] as const)
      expect(imageLine(ref).length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('small views', () => {
  test('docker-shared-layers: the base is stored once', async () => {
    const { container } = render(<DockerSharedLayers />)
    press('docker pull learn-api', 'docker pull learn-worker')
    expect(screen.getByText('360 MB')).toBeInTheDocument()
    press('docker rmi learn-api')
    expect(screen.getByText('265 MB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-tag-moves: the same tag, two images', async () => {
    const { container } = render(<DockerTagMoves />)
    press('Deploy to vm-1', 'Push billing:1.4 again', 'Deploy to vm-2')
    expect(screen.getAllByText('not the same')).toHaveLength(2)
    pick('A digest')
    press('Deploy to vm-1', 'Push billing:1.4 again', 'Deploy to vm-2')
    expect(screen.queryByText('not the same')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-cache-key: only the content counts', async () => {
    const { container } = render(<DockerCacheKey />)
    expect(screen.getAllByText('CACHED')).toHaveLength(2)
    pick('Change a line in app.py')
    expect(screen.getAllByText('runs again')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-build-output: a code change keeps the download', async () => {
    const { container } = render(<DockerBuildOutput />)
    expect(screen.getAllByText('CACHED')).toHaveLength(2)
    pick('go.mod: a new module')
    expect(screen.queryByText('CACHED')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-build-context: a pattern makes it smaller', async () => {
    const { container } = render(<DockerBuildContext />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'test-data' }))
    expect(screen.getByText('457 MB sent')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-deleted-file: the layer still has the key', async () => {
    const { container } = render(<DockerDeletedFile />)
    press('List the folder in a container', 'Unpack each layer')
    expect(place('What you find').getByText('no key')).toBeInTheDocument()
    expect(screen.getAllByText('key found')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })
})
