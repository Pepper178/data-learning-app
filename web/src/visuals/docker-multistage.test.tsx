import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { toEnd } from '../test/reachable'
import DockerMultistage, {
  DockerBaseContents,
  DockerCacheMount,
  DockerStageCopy,
  DockerUidMount,
} from './docker-multistage'
import { access, cacheMachine, finalMb, takes } from './models/docker-image-views'
import {
  buildMachine,
  code,
  instructions,
  layers,
  leaks,
  linesOf,
  sizeMb,
  tools,
  type Settings,
} from './models/docker-multistage'

const ALL: Settings[] = (['single', 'multi'] as const).flatMap((stages) =>
  (['full', 'slim'] as const).flatMap((base) =>
    (['copy', 'mount'] as const).map((login) => ({ stages, base, login })),
  ),
)

describe('docker-multistage model', () => {
  test('the login ships only when it was copied into the one stage that ships', () => {
    for (const s of ALL) expect(leaks(s)).toBe(s.stages === 'single' && s.login === 'copy')
  })

  test('a secret mount leaves the login in no layer of any stage', () => {
    for (const s of ALL.filter((x) => x.login === 'mount'))
      expect(instructions(s).some((i) => i.layer?.secret)).toBe(false)
  })

  test('a layer never shrinks an image', () => {
    for (const s of ALL) {
      const sizes = instructions(s).map((_, i) =>
        sizeMb(layers(s, { ran: i + 1, listed: false, opened: false }, 'final')),
      )
      expect(sizes).toEqual(sizes.toSorted((a, b) => a - b))
    }
  })

  test('uv ships only in a single stage', () => {
    for (const s of ALL) expect(tools(s).includes('uv')).toBe(s.stages === 'single')
  })

  test('Forward runs every line, looks twice and reveals the answer', () => {
    for (const settings of ALL) {
      const m = buildMachine(settings)
      const end = toEnd(m, m.initial, { type: 'predict', value: null })
      expect(end.s).toEqual({ ran: instructions(settings).length, listed: true, opened: true })
      expect(end.question?.options).toContain(end.question?.answer)
      expect(end.question?.revealed).toBe(true)
      expect(instructions(settings).flatMap((_, i) => linesOf(settings, i))).toEqual(
        code(settings).map((_, i) => i),
      )
    }
  })

  test('the Dockerfile fits the panel', () => {
    for (const s of ALL) for (const l of code(s)) expect(l.length, l).toBeLessThanOrEqual(34)
  })
})

describe('small models', () => {
  test('a wide path takes node_modules along', () => {
    expect(takes('dist').map((f) => f.path)).toEqual(['/app/dist'])
    expect(finalMb('dist')).toBe(53)
    expect(finalMb('app')).toBe(537)
  })

  test('root passes every check, 10001 gets what everybody gets', () => {
    expect(access('root', 'rw-------')).toBe('read and write')
    expect(access('app', 'rw-r--r--')).toBe('read only')
    expect(access('app', 'rw-------')).toBe('no access')
  })

  test('the second build downloads one package only with a cache mount', () => {
    for (const mount of [true, false]) {
      const m = cacheMachine(mount)
      expect(toEnd(m, m.initial)).toEqual({ builds: 2, downloaded: mount ? 1 : 60 })
    }
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const forward = (n: number) => press(...Array.from({ length: n }, () => 'Forward'))

describe('docker-multistage visuals', () => {
  test('a login that rm removed is still in its layer', async () => {
    const { container } = render(<DockerMultistage />)
    expect(button('Open every layer')).toHaveAttribute('aria-disabled', 'true')
    forward(7)
    pick('No, it was never in any layer')
    press('Lock in', 'List /root in a container', 'Open every layer')
    expect(place('The only stage').getByText('login found')).toBeInTheDocument()
    expect(screen.getByText(/Result: Yes, in one of its layers/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the cache of uv is in /root of a single stage, not of a runtime stage', () => {
    render(<DockerMultistage />)
    forward(7)
    press('Skip', 'List /root in a container')
    expect(screen.getByText('.cache')).toBeInTheDocument()
    pick('Build + runtime stages')
    forward(9)
    press('Skip', 'List /root in a container')
    expect(screen.getByText('.profile')).toBeInTheDocument()
    expect(screen.queryByText('.cache')).toBeNull()
  })

  test('two stages: only /app/.venv is taken over', () => {
    render(<DockerMultistage />)
    pick('Build + runtime stages')
    forward(9)
    press('Skip', 'Open every layer')
    expect(place('Runtime stage').getByText('/app/.venv')).toBeInTheDocument()
    expect(place('Runtime stage').queryByText(/netrc/)).toBeNull()
    expect(place('Build stage').getByText('does not ship')).toBeInTheDocument()
    expect(screen.getByText('220 MB')).toBeInTheDocument()
  })

  test('docker-stage-copy: the path decides the size', async () => {
    const { container } = render(<DockerStageCopy />)
    expect(place('Last stage').getByText('53 MB')).toBeInTheDocument()
    pick('/app')
    expect(place('Last stage').getByText('537 MB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-base-contents: distroless has no shell', async () => {
    const { container } = render(<DockerBaseContents />)
    pick('Distroless')
    expect(screen.getByText(/executable file not found/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-uid-mount: root reads the key, 10001 does not', async () => {
    const { container } = render(<DockerUidMount />)
    expect(screen.getAllByText('read and write')).toHaveLength(2)
    pick('USER 10001')
    expect(screen.getByText('no access')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-cache-mount: the second build downloads one package', async () => {
    const { container } = render(<DockerCacheMount />)
    press('Build', 'Change one package, build')
    expect(screen.getByText('sent 1 package')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
