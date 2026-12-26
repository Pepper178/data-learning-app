import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import LinuxMemoryPressure, { LinuxFreeOutput, LinuxLoadAverage } from './linux-memory-pressure'
import {
  free,
  freeOutput,
  load,
  memory,
  RAM,
  used,
  type MemEvent,
} from './models/linux-memory-pressure'

const EVENTS: MemEvent[] = [{ type: 'read' }, { type: 'grow' }]
const ALL = [true, false].flatMap((swap) => [true, false].map((protect) => ({ swap, protect })))

describe('model', () => {
  test('RAM is never over-used, and a protected process survives', () => {
    for (const s of ALL)
      for (const { s: m } of reachable(memory(s), EVENTS)) {
        expect(free(m)).toBeGreaterThanOrEqual(0)
        expect(used(m) + m.cache + free(m)).toBe(RAM)
        if (!s.swap) expect(m.swapped).toBe(0)
        if (s.protect) expect(m.killed).not.toBe('postgres')
      }
  })

  test('Forward always reaches a kill', () => {
    for (const s of ALL) {
      const m = memory(s)
      expect(toEnd(m, m.initial, { type: 'predict', value: null }).s.killed).not.toBeNull()
    }
  })

  test('both settings can change who is killed', () => {
    const dead = (swap: boolean, protect: boolean) => {
      const m = memory({ swap, protect })
      return toEnd(m, m.initial, { type: 'predict', value: null }).s.killed
    }
    expect(dead(false, false)).toBe('postgres')
    expect(dead(false, true)).toBe('loader')
    expect(dead(true, false)).toBe('loader')
  })

  test('used is total minus available, as free 4.0 prints it', () => {
    for (const asked of [true, false]) {
      const r = freeOutput(asked)
      expect(r.used).toBe(r.total - r.available)
      expect(r.used + r.free + r.cache).toBe(r.total)
    }
  })

  test('small models', () => {
    expect(load(2, 6)).toEqual({ load: 8, cpu: 50 })
  })
})

describe('views', () => {
  test('the loader is killed in the end', async () => {
    const { container } = render(<LinuxMemoryPressure />)
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    press('Read a big file')
    for (let i = 0; i < 5; i++) {
      const skip = screen.queryByRole('button', { name: 'Skip' })
      if (skip) fireEvent.click(skip)
      press('Forward')
    }
    expect(screen.getByText('killed')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const a = render(<LinuxLoadAverage />)
    expect(screen.getByText('CPU busy: 50%')).toBeInTheDocument()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxFreeOutput />)
    fireEvent.click(screen.getByRole('button', { name: 'An app takes 8 GB more' }))
    expect(screen.getByText(/used grew by 8 GB/)).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
  })
})
