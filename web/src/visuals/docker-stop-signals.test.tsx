import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import {
  DockerEntrypointExec,
  DockerExitDecode,
  DockerGracePeriod,
  DockerRestartPolicy,
  DockerTwoViews,
} from './docker-stop-signals'
import {
  CODES,
  ENDS,
  POLICIES,
  processes,
  restarts,
  signalOf,
  stopWith,
  WORK_S,
} from './models/docker-process-views'

describe('small models', () => {
  test('codes above 128 name a signal, the others do not', () => {
    for (const code of Object.keys(CODES).map(Number))
      expect(signalOf(code) !== null).toBe(code > 128)
    expect(signalOf(139)).toBe('SIGSEGV')
  })

  test('stopping never takes longer than the grace period or the work', () => {
    for (const grace of [5, 10, 20, 40]) {
      const r = stopWith(grace)
      expect(r.seconds).toBe(Math.min(grace, WORK_S))
      expect(r.exitCode).toBe(r.clean ? 0 : 137)
    }
  })

  test('only a reboot after docker stop separates always from unless-stopped', () => {
    const differ = ENDS.filter(
      ({ end }) => restarts('always', end) !== restarts('unless-stopped', end),
    )
    expect(differ.map((d) => d.end)).toEqual(['stopped'])
    expect(POLICIES.filter((p) => restarts(p, 'error'))).toEqual([
      'on-failure',
      'always',
      'unless-stopped',
    ])
  })

  test('there is always exactly one PID 1', () => {
    for (const exec of [true, false])
      expect(processes(exec).filter((p) => p.pid === 1)).toHaveLength(1)
  })
})

const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('small views', () => {
  test('docker-two-views: one process, two numbers', async () => {
    const { container } = render(<DockerTwoViews />)
    expect(place('The host answers').getByText('48211 uvicorn')).toBeInTheDocument()
    expect(place('Container api answers').getByText('1 uvicorn')).toBeInTheDocument()
    pick('What is in /etc/os-release?')
    expect(place('Container api answers').getByText('Debian 13')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-entrypoint-exec: with exec the app is PID 1', async () => {
    const { container } = render(<DockerEntrypointExec />)
    expect(screen.getByText('/bin/sh /start.sh', { exact: false })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'exec in the last line' }))
    expect(screen.queryByText('/bin/sh /start.sh', { exact: false })).toBeNull()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-grace-period: 10 s are not enough for 20 s of work', async () => {
    const { container } = render(<DockerGracePeriod />)
    expect(screen.getByText('10 s, exit code 137')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '30' } })
    expect(screen.getByText('20 s, exit code 0')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-exit-decode: 127 is not a signal', async () => {
    const { container } = render(<DockerExitDecode />)
    expect(screen.getByText('SIGSEGV')).toBeInTheDocument()
    pick('127')
    expect(screen.getByText('not a signal')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('docker-restart-policy: always even undoes docker stop', async () => {
    const { container } = render(<DockerRestartPolicy />)
    expect(screen.getAllByText('stays down')).toHaveLength(3)
    pick('always')
    expect(screen.getAllByText('starts again')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })
})
