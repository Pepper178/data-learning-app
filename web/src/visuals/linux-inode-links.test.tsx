import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import LinuxInodeLinks, {
  LinuxInodeFull,
  LinuxLinkCount,
  LinuxNameLookup,
} from './linux-inode-links'
import {
  dfGb,
  duGb,
  exists,
  fill,
  inodeLinks,
  names,
  type LinkEvent,
} from './models/linux-inode-links'

const EVENTS = (['hard', 'soft', 'open', 'rmMain', 'rmArchive', 'close', 'truncate'] as const).map(
  (type) => ({ type }) as LinkEvent,
)

describe('model', () => {
  const states = reachable(inodeLinks, EVENTS).map((a) => a.s)

  test('space is held exactly while a name or an open file is left', () => {
    for (const f of states) {
      expect(exists(f)).toBe(names(f) > 0 || f.open)
      expect(duGb(f)).toBeLessThanOrEqual(dfGb(f))
      if (!exists(f)) expect(dfGb(f)).toBe(0)
    }
  })

  test('after a truncate no note says that blocks are still in use', () => {
    const m = inodeLinks
    let state = m.initial
    for (const type of ['open', 'truncate', 'rmMain'] as const) {
      const r = m.step(state, { type })
      expect(r).not.toBeNull()
      if (!r) return
      expect(r.note).not.toMatch(/stay in use/)
      state = r.state
    }
    expect(m.step(state, { type: 'close' })?.note).not.toMatch(/blocks are free now/)
  })

  test('Forward ends with everything freed', () => {
    const end = toEnd(inodeLinks, inodeLinks.initial, { type: 'predict', value: null }).s
    expect(exists(end)).toBe(false)
    expect(end.latest).toBe(true)
  })

  test('small files run out of inodes, large files of blocks', () => {
    expect(fill(1)).toMatchObject({ inodePct: 100, blockPct: 25 })
    expect(fill(16)).toMatchObject({ inodePct: 100, blockPct: 100 })
    expect(fill(1024).blockPct).toBe(100)
    expect(fill(1024).inodePct).toBeLessThan(5)
  })
})

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const place = (name: string) => within(screen.getByRole('region', { name: new RegExp(name) }))

describe('views', () => {
  test('rm of the last name keeps the blocks while the loader holds the file', async () => {
    const { container } = render(<LinuxInodeLinks />)
    press('Loader opens')
    press('Skip')
    press('rm in/')
    expect(place('Disk').getByText('inode 531: 30 GB')).toBeInTheDocument()
    expect(place('Names').getByText('no names left')).toBeInTheDocument()
    press('Loader closes')
    expect(place('Disk').getByText('blocks free')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    const a = render(<LinuxNameLookup />)
    fireEvent.click(screen.getByRole('radio', { name: '/srv/latest' }))
    expect(screen.getByText(/symbolic link: "in\/a\.csv"/)).toBeInTheDocument()
    expect(await seriousViolations(a.container)).toEqual([])
    a.unmount()
    const b = render(<LinuxLinkCount />)
    press('rm in/a.csv')
    press('rm old/a.csv')
    expect(screen.getByText('blocks free')).toBeInTheDocument()
    expect(await seriousViolations(b.container)).toEqual([])
    b.unmount()
    render(<LinuxInodeFull />)
    expect(screen.getByText('blocks used: 25%')).toBeInTheDocument()
  })
})
