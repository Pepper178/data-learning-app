import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DockerStorageLifecycle, {
  DockerCopyUp,
  DockerMountKinds,
  DockerTmpfsMemory,
  DockerVolumeOwner,
  DockerVolumePile,
} from './docker-storage-lifecycle'
import type { Machine } from './kit/sim'
import {
  code,
  lost,
  storageMachine,
  visible,
  type Event,
  type State,
  type Storage,
} from './models/docker-storage-lifecycle'
import {
  canWrite,
  COPY_UP,
  leftBehind,
  memory,
  OWNER,
  PILE,
  SOURCES,
  type CopyEvent,
  type OwnerEvent,
  type PileEvent,
} from './models/docker-storage-views'

const KINDS: Storage[] = ['layer', 'named', 'bind', 'tmpfs', 'anonymous']
const run = (storage: Storage, ...types: Event['type'][]): State => {
  const m = storageMachine(storage)
  return types.reduce((state, type) => m.step(state, { type })?.state ?? state, m.initial).s
}

describe('docker-storage-lifecycle model', () => {
  test('what the app still sees after each command', () => {
    const sees = (...types: Event['type'][]) =>
      Object.fromEntries(KINDS.map((k) => [k, visible(k, run(k, 'upload', ...types)).length]))
    expect(sees('restart')).toEqual({ layer: 1, named: 1, bind: 1, tmpfs: 0, anonymous: 1 })
    expect(sees('recreate')).toEqual({ layer: 0, named: 1, bind: 1, tmpfs: 0, anonymous: 1 })
    expect(sees('down', 'up')).toEqual({ layer: 0, named: 1, bind: 1, tmpfs: 0, anonymous: 0 })
    expect(sees('down-v', 'up')).toEqual({ layer: 0, named: 0, bind: 1, tmpfs: 0, anonymous: 0 })
  })

  test('after down an anonymous volume is not lost, and a later down -v does not find it', () => {
    const s = run('anonymous', 'upload', 'down', 'up', 'down-v')
    expect(lost(s)).toBe(0)
    expect(s.anonymous.map((v) => [v.files.length, v.container])).toEqual([[1, null]])
    expect(lost(run('anonymous', 'upload', 'down-v'))).toBe(1)
  })

  test('down -v names the uploads that went with the container', () => {
    for (const k of ['layer', 'tmpfs'] as const) {
      const m = storageMachine(k)
      const one = m.step(m.initial, { type: 'upload' })?.state ?? m.initial
      expect(m.step(one, { type: 'down-v' })?.note).toContain('1 upload went with it')
      expect(m.step(m.initial, { type: 'down-v' })?.note).not.toContain('went with it')
    }
  })

  test('every volume without a name has a name of its own that looks like one', () => {
    const cycles = Array.from({ length: 8 }, () => ['down', 'up'] as const).flat()
    const names = run('anonymous', ...cycles).anonymous.map((v) => v.name)
    expect(new Set(names).size).toBe(9)
    for (const name of names) expect(name).toMatch(/^[0-9a-f]{8}…$/)
    // Docker never gives the name of a deleted volume to a new one.
    const first = run('anonymous').anonymous[0]?.name
    expect(run('anonymous', 'down-v', 'up').anonymous[0]?.name).not.toBe(first)
  })

  test('a changed file of the image never outlives its container', () => {
    for (const k of KINDS) {
      expect(run(k, 'edit', 'restart').container?.edited).toBe(true)
      expect(run(k, 'edit', 'recreate').container?.edited).toBe(false)
    }
  })

  test('Forward always ends, with one revealed prediction where uploads could be lost', () => {
    for (const k of KINDS) {
      const m = storageMachine(k)
      const end = toEnd(m, m.initial, { type: 'predict', value: null })
      expect(end.s.done).toEqual(expect.arrayContaining(['recreate', 'down', 'down-v']))
      expect(end.question?.revealed).toBe(true)
      expect(end.question?.answer).toBe(
        k === 'layer' || k === 'tmpfs' ? 'None of them' : 'All of them',
      )
    }
  })

  test('the compose file fits the panel', () => {
    for (const k of KINDS) for (const l of code(k)) expect(l.length, l).toBeLessThanOrEqual(34)
    for (const m of Object.values(SOURCES)) expect(m.yaml.length).toBeLessThanOrEqual(36)
  })
})

describe('small models', () => {
  test('a pile never counts a volume twice', () => {
    const events: PileEvent[] = [{ type: 'replace' }, { type: 'prune' }]
    for (const s of reachable(PILE, events)) expect(leftBehind(s)).toBeGreaterThanOrEqual(0)
  })

  test('a deleted file is the end; before that, a change makes one copy', () => {
    const events: CopyEvent[] = [{ type: 'change' }, { type: 'delete' }]
    const change = COPY_UP.step(COPY_UP.initial, { type: 'change' })
    expect(change?.state.copy).toBe('copied')
    const gone = COPY_UP.step(COPY_UP.initial, { type: 'delete' })?.state ?? COPY_UP.initial
    for (const e of events) expect(COPY_UP.step(gone, e)).toBeNull()
  })

  test('v2 is denied only on the volume that v1 left', () => {
    const events: OwnerEvent[] = [{ type: 'v1' }, { type: 'v2' }, { type: 'chown' }]
    for (const s of reachable(OWNER, events))
      if (s.version === 2) expect(canWrite(s)).toBe(s.volume?.owner === 10001)
  })

  test('the file and the app share one limit', () => {
    expect(memory(300)).toEqual({ used: 500, killed: false })
    expect(memory(350).killed).toBe(true)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('docker-storage-lifecycle visuals', () => {
  test('the writable layer goes with the container', async () => {
    const { container } = render(<DockerStorageLifecycle />)
    press('Forward', 'Forward', 'Forward')
    pick('All of them')
    press('Lock in', 'Forward')
    expect(screen.getByText(/Result: None of them/)).toBeInTheDocument()
    expect(place('Writable layer of container 2').getByText('empty')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a volume without a name is left behind by down', async () => {
    const { container } = render(<DockerStorageLifecycle />)
    pick('VOLUME in the image')
    press('Upload a photo', 'down', 'up -d')
    expect(place('Volume f37ff873…').getByText('photo-1.jpg')).toBeInTheDocument()
    expect(place('Volume f37ff873…').getByText('left behind')).toBeInTheDocument()
    expect(place('Volume 9c0142be…').getByText('used by container 2')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-copy-up: one row copies the whole file', async () => {
    const { container } = render(<DockerCopyUp />)
    press('Reads a row')
    expect(place('Writable layer').getByText('almost nothing')).toBeInTheDocument()
    press('Changes a row')
    expect(place('Writable layer').getByText('800 MB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-mount-kinds: a dot makes it a host folder', async () => {
    const { container } = render(<DockerMountKinds />)
    pick('./pgdata')
    expect(screen.getByText('bind mount')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-volume-pile: prune takes the ones left behind', async () => {
    const { container } = render(<DockerVolumePile />)
    press('docker rm -f, docker run', 'docker rm -f, docker run')
    expect(screen.getAllByText('dangling')).toHaveLength(2)
    press('docker volume prune')
    expect(screen.queryByText('dangling')).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-tmpfs-memory: a big file kills the app', async () => {
    const { container } = render(<DockerTmpfsMemory />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '350' } })
    expect(screen.getByText('OOM killed')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-volume-owner: the old volume keeps its owner', async () => {
    const { container } = render(<DockerVolumeOwner />)
    press('Start v1', 'Start v2')
    expect(screen.getByText('permission denied')).toBeInTheDocument()
    press('chown the volume to 10001')
    expect(screen.getByText('can write')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})

/** Every reachable state keeps the count right, whatever the learner presses. */
test('uploads are visible, stored elsewhere or lost, and never counted twice', () => {
  const types = ['upload', 'recreate', 'down', 'up', 'down-v'] as const
  for (const k of KINDS) {
    const m = storageMachine(k)
    const bare: Machine<State, Event> = {
      ...m,
      initial: m.initial.s,
      step: (s, e) => {
        // Few containers and uploads are enough to meet every case.
        if (s.made > 3 || (s.sent > 1 && e.type === 'upload')) return null
        const out = m.step({ s, question: null }, e)
        return out && { ...out, state: { ...out.state.s, done: [] } }
      },
      next: () => null,
    }
    for (const s of reachable(
      bare,
      types.map((type) => ({ type })),
    )) {
      expect(lost(s)).toBeGreaterThanOrEqual(0)
      expect(lost(s) + visible(k, s).length).toBeLessThanOrEqual(s.sent)
    }
  }
})
