import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import LinuxProcessSignals, {
  LinuxForkExec,
  LinuxOrphan,
  LinuxProcStates,
} from './linux-process-signals'
import { signals, type ProcEvent } from './models/linux-process-signals'

const EVENTS = (['stall', 'answer', 'term', 'kill', 'wait', 'endParent'] as const).map(
  (type) => ({ type }) as ProcEvent,
)

describe('model', () => {
  test('the lock goes only through a handler, and a zombie needs a living parent', () => {
    for (const handles of [true, false])
      for (const { s } of reachable(signals(handles), EVENTS)) {
        if (s.loader === 'Z') expect(s.parent).toBe(true)
        if (!s.lock) expect(handles && s.status === 143).toBe(true)
        if (s.status === 137) expect(s.lock).toBe(true)
      }
  })

  test('Forward ends with the loader gone', () => {
    const m = signals(true)
    expect(toEnd(m, m.initial, { type: 'predict', value: null }).s.loader).toBe('gone')
  })
})

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('views', () => {
  test('KILL waits while the loader is in D', async () => {
    const { container } = render(<LinuxProcessSignals />)
    press('Disk stalls')
    press('Skip')
    press('kill -KILL')
    expect(screen.getByText('python3 load.py')).toBeInTheDocument()
    press('Disk answers')
    expect(screen.getByText('left behind')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const a = render(<LinuxForkExec />)
    press('fork')
    press('exec ls')
    expect(screen.getByText('PID 905 ls')).toBeInTheDocument()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxProcStates />)
    fireEvent.click(screen.getByRole('radio', { name: 'Z' }))
    expect(screen.getByText("the parent's wait()")).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
    b.unmount()
    const c = render(<LinuxOrphan />)
    press('The parent exits')
    expect(screen.getByText('adopted')).toBeInTheDocument()
    expect(await seriousViolations(c.container)).toEqual([])
  })
})
