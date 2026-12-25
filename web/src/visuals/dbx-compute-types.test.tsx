import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import {
  IdleTimeout,
  JobClusters,
  TwoBills,
  WarehouseClusters,
  WhatRuns,
} from './dbx-compute-types'
import { place, radio, readout } from './dbx-test-kit'
import { COMMANDS, jobClusters, LINES, minutes, spread, uptime } from './models/dbx-compute-views'

const slide = (value: number) =>
  fireEvent.change(screen.getByRole('slider'), { target: { value: String(value) } })

describe('rules of the compute views', () => {
  test('a longer timeout never adds starts and never saves minutes', () => {
    let before = uptime(COMMANDS, 5, 10)
    for (let idle = 20; idle <= 120; idle += 10) {
      const now = uptime(COMMANDS, 5, idle)
      expect(now.length).toBeLessThanOrEqual(before.length)
      expect(minutes(now)).toBeGreaterThanOrEqual(minutes(before))
      before = now
    }
  })

  test('shared or not, both tasks run after the one before them', () => {
    expect(jobClusters(false)).toMatchObject({ end: 36 })
    expect(jobClusters(true)).toMatchObject({ end: 31 })
    for (const shared of [true, false])
      for (const slots of jobClusters(shared).clusters)
        for (const [i, slot] of slots.entries()) if (i > 0) expect(slot.from).toBe(slots[i - 1]?.to)
  })

  test('every query runs or waits', () => {
    for (const max of [1, 2, 4])
      for (let q = 5; q <= 50; q += 5) {
        const { clusters, queued } = spread(q, max)
        expect(clusters.reduce((a, b) => a + b, 0) + queued).toBe(q)
        expect(clusters.length).toBeLessThanOrEqual(max)
      }
  })

  test('code fits a phone', () => {
    for (const line of Object.values(LINES))
      for (const text of line.code) expect(text.length).toBeLessThanOrEqual(34)
  })
})

describe('small views of the Learn steps', () => {
  test('what serverless refuses', async () => {
    const user = userEvent.setup()
    const { container } = render(<WhatRuns />)
    await user.click(radio('Cache a table'))
    expect(place('Classic cluster').getByText('works')).toBeInTheDocument()
    expect(place('Serverless notebook').getByText('error')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('idle minutes against starts', async () => {
    const { container } = render(<IdleTimeout />)
    slide(10)
    expect(readout('starts to wait for')).toBe('4')
    expect(readout('on, but idle')).toBe('40 min')
    slide(120)
    expect(readout('starts to wait for')).toBe('2')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('a shared cluster waits for the task between', async () => {
    const user = userEvent.setup()
    const { container } = render(<JobClusters />)
    await user.click(radio('one shared job cluster'))
    expect(place('Shared cluster').getByText('min 15 to 21: idle')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('queries queue when the clusters are full', async () => {
    const user = userEvent.setup()
    const { container } = render(<WarehouseClusters />)
    expect(place('Queue').getByText('5 queries')).toBeInTheDocument()
    await user.click(radio('4'))
    expect(place('Queue').getByText('nobody waits')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('serverless is on one bill', async () => {
    const user = userEvent.setup()
    const { container } = render(<TwoBills />)
    expect(screen.getByText('10 machine hours')).toBeInTheDocument()
    await user.click(radio('Serverless'))
    expect(screen.getByText('no machines for this job')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
