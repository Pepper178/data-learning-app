import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import {
  DockerScanGate,
  DockerSecretFile,
  DockerSetuid,
  DockerSocketProxy,
  DockerStartOrder,
} from './docker-hardening'
import {
  apiRuns,
  DAYS,
  dayOf,
  EXPIRES,
  ORDER,
  PASSING,
  scanPasses,
  type OrderEvent,
} from './models/docker-compose-views'

describe('small models', () => {
  test('api runs only after a healthy postgres and a migration that ended with 0', () => {
    const events: OrderEvent[] = [
      { type: 'healthy' },
      { type: 'exit', code: 0 },
      { type: 'exit', code: 1 },
      { type: 'retry' },
    ]
    const states = reachable(ORDER, events)
    expect(states.some(apiRuns)).toBe(true)
    for (const s of states) if (apiRuns(s)) expect(s.postgres).toBe('healthy')
  })

  test('an exception is over from the start of its date', () => {
    const days = Array.from({ length: DAYS + 1 }, (_, i) => dayOf(i))
    expect(days).toContain(EXPIRES)
    expect(days.filter((d) => scanPasses(d, true))).toEqual(days.slice(0, days.indexOf(EXPIRES)))
    expect(days.some((d) => scanPasses(d, false))).toBe(false)
  })

  test('code fits the panel', () => {
    for (const p of Object.values(PASSING))
      for (const l of p.yaml) expect(l.length, l).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('small views', () => {
  test('docker-start-order: a failed migration keeps the api down until it is fixed', async () => {
    const { container } = render(<DockerStartOrder />)
    expect(button('api-migrate succeeds')).toHaveAttribute('aria-disabled', 'true')
    press('postgres gets healthy', 'api-migrate fails')
    expect(place('Services').getByText('not started')).toBeInTheDocument()
    press('Fix it, up -d again', 'api-migrate succeeds')
    expect(place('Services').getByText('running')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-setuid: the setting stops the way to root', async () => {
    const { container } = render(<DockerSetuid />)
    expect(place('su, started by the app').getByText('0')).toBeInTheDocument()
    press('no-new-privileges:true')
    expect(place('su, started by the app').getByText('10001')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-socket-proxy: reading passes, creating does not', async () => {
    const { container } = render(<DockerSocketProxy />)
    expect(screen.getByText('done, as root')).toBeInTheDocument()
    pick('Filtered proxy')
    expect(screen.getByText('403 Forbidden')).toBeInTheDocument()
    expect(screen.getAllByText('answered')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-socket-proxy: another case than the quick check below it', () => {
    render(<DockerSocketProxy />)
    expect(screen.getByRole('region', { name: 'Requests from Traefik' })).toBeInTheDocument()
  })

  test('docker-secret-file: a path does not give the password away', async () => {
    const { container } = render(<DockerSecretFile />)
    expect(screen.getAllByText('has the password')).toHaveLength(2)
    pick('As a secret file')
    expect(screen.getAllByText('has only a path')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-scan-gate: the exception ends on its date', async () => {
    const { container } = render(<DockerScanGate />)
    expect(screen.getByText('exit code 0, build goes on')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '20' } })
    expect(screen.getByText('exit code 1, build stops')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
