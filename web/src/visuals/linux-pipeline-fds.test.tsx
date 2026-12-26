import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { toEnd } from '../test/reachable'
import LinuxPipelineFds, {
  LinuxExitPipe,
  LinuxQuoting,
  LinuxRedirectOrder,
} from './linux-pipeline-fds'
import { pipeline, pipeStatus, result, words, type Settings } from './models/linux-pipeline-fds'

const all: Settings[] = (['out', 'split', 'both', 'late'] as const).flatMap((redirect) =>
  (['none', 'extract', 'transform'] as const).flatMap((fails) =>
    [true, false].flatMap((pipefail) =>
      [true, false].map((errexit) => ({ redirect, fails, pipefail, errexit })),
    ),
  ),
)

describe('model', () => {
  test('only a clean run with a clean file publishes a complete file', () => {
    for (const s of all) {
      const r = result(s)
      expect(r.published === 'Yes, complete').toBe(s.fails === 'none' && s.redirect !== 'both')
      if (s.errexit && s.pipefail && s.fails !== 'none') expect(r.published).toBe('No')
      const m = pipeline(s)
      expect(toEnd(m, m.initial, { type: 'predict', value: null }).s.done).toBe(5)
    }
  })

  test('a writer whose reader failed part way ends with SIGPIPE', () => {
    const s: Settings = { redirect: 'out', fails: 'transform', pipefail: true, errexit: true }
    expect(result(s).codes).toEqual([141, 1])
    expect(result(s).status).toBe(1)
  })

  test('statuses and words', () => {
    expect(pipeStatus([1, 1, 0], false)).toBe(0)
    expect(pipeStatus([1, 0, 0], true)).toBe(1)
    expect(words('space', 'bare')).toEqual(['daily', 'sales.csv'])
    expect(words('star', 'double')).toEqual(['*.csv'])
  })
})

describe('views', () => {
  test('without pipefail a half file is published', async () => {
    const { container } = render(<LinuxPipelineFds />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    expect(screen.getByText('ready/orders.csv')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the redirection creates the file before anything runs', () => {
    render(<LinuxPipelineFds />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    expect(screen.queryByText('no file yet')).toBeNull()
    expect(screen.getByText('empty')).toBeInTheDocument()
  })

  test('small views', async () => {
    const a = render(<LinuxRedirectOrder />)
    fireEvent.click(screen.getByRole('radio', { name: '2>&1 > run.log' }))
    expect(screen.getByText('1. fd 2 → copy of fd 1: terminal')).toBeInTheDocument()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxExitPipe />)
    expect(screen.getByText('0', { selector: 'strong' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'pipefail' }))
    expect(screen.getByText('1', { selector: 'strong' })).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
    b.unmount()
    const c = render(<LinuxQuoting />)
    expect(screen.getByText('2: b.csv')).toBeInTheDocument()
    expect(await seriousViolations(c.container)).toEqual([])
  })
})
