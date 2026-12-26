import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { toEnd } from '../test/reachable'
import LinuxPermissionCheck, {
  LinuxDirBits,
  LinuxSetgidFolder,
  LinuxUmask,
} from './linux-permission-check'
import {
  allowed,
  bits,
  checks,
  classOf,
  masked,
  permissionWalk,
  type Settings,
} from './models/linux-permission-check'

const base: Settings = { user: 'loader', op: 'read', dir: '750', file: '640' }

describe('model', () => {
  test('only the first matching class counts', () => {
    expect(classOf('ana', { owner: 'ana', group: 'etl' })).toBe('owner')
    expect(allowed({ ...base, user: 'ana', file: '044' })).toBe(false)
    expect(allowed({ ...base, file: '044' })).toBe(true)
    expect(bits('2770', 'group')).toBe('rwx')
  })

  test('delete depends on the directory, not the file', () => {
    expect(allowed({ ...base, op: 'delete' })).toBe(false)
    expect(allowed({ ...base, op: 'delete', dir: '2770', file: '600' })).toBe(true)
    expect(allowed({ ...base, user: 'guest' })).toBe(false)
    expect(checks({ ...base, user: 'guest' })).toHaveLength(3)
  })

  test('every setting ends, and root passes', () => {
    for (const user of ['loader', 'ana', 'guest', 'root'] as const)
      for (const op of ['read', 'create', 'delete'] as const) {
        const s = { ...base, user, op }
        const m = permissionWalk(s)
        const end = toEnd(m, m.initial, { type: 'predict', value: null }).s
        expect(end.done).toBe(checks(s).length)
        if (user === 'root') expect(allowed(s)).toBe(true)
      }
  })

  test('umask removes bits', () => {
    expect(masked(0o666, '027')).toBe('640')
    expect(masked(0o777, '077')).toBe('700')
  })
})

describe('views', () => {
  test('the walk stops at in/ for a delete with mode 750', async () => {
    const { container } = render(<LinuxPermissionCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    expect(screen.getByText('group: denied')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const a = render(<LinuxDirBits />)
    expect(screen.getByText('names only')).toBeInTheDocument()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxUmask />)
    fireEvent.click(screen.getByRole('radio', { name: '027' }))
    expect(screen.getByText('640')).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
    b.unmount()
    const c = render(<LinuxSetgidFolder />)
    fireEvent.click(screen.getByRole('button', { name: 'setgid on drop/' }))
    expect(screen.getAllByText('shared group')).toHaveLength(2)
    expect(await seriousViolations(c.container)).toEqual([])
  })
})
