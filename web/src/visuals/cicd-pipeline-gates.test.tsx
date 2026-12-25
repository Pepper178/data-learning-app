import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import {
  CiActionPin,
  CiJobOrder,
  CiPushPull,
  CiRebuildDigest,
  CiUpToDate,
} from './cicd-pipeline-gates'
import { button, place, radio } from './dbx-test-kit'
import {
  actionMachine,
  digest,
  mainIsRed,
  mergeMachine,
  schedule,
  type ActionEvent,
  type MergeEvent,
} from './models/cicd-views'

const MERGE: MergeEvent[] = [{ type: 'merge' }, { type: 'update' }, { type: 'fix' }]
const ACTION: ActionEvent[] = [{ type: 'move' }, { type: 'run' }]

describe('ci small models', () => {
  test('needs saves runner time on a failure; side by side is faster when green', () => {
    expect(schedule(true, 'lint')).toMatchObject({ known: 20, used: 20 })
    expect(schedule(false, 'lint')).toMatchObject({ known: 20, used: 380 })
    expect(schedule(true, 'none')).toMatchObject({ known: 380, used: 380 })
    expect(schedule(false, 'none')).toMatchObject({ known: 240, used: 380 })
  })

  test('scan never runs before the image is built, or without one', () => {
    for (const needs of [true, false]) {
      const at = (fails: 'none' | 'build', name: string) =>
        schedule(needs, fails).jobs.find((j) => j.name === name)
      expect(at('none', 'scan')?.from).toBeGreaterThanOrEqual(at('none', 'build')?.to ?? Infinity)
      expect(at('build', 'scan')?.result).toBe('skipped')
    }
  })

  test('with the up-to-date rule main is never red; without it, it can be', () => {
    expect(reachable(mergeMachine(true), MERGE).some(mainIsRed)).toBe(false)
    expect(reachable(mergeMachine(false), MERGE).some(mainIsRed)).toBe(true)
  })

  test('a SHA never runs unknown code; a moved tag does', () => {
    const unknown = (pin: 'tag' | 'sha') =>
      reachable(actionMachine(pin), ACTION).some((s) => s.ran === 'unknown')
    expect([unknown('sha'), unknown('tag')]).toEqual([false, true])
  })

  test('digests differ', () => {
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(digest)).size).toBe(8)
  })
})

const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))

describe('ci small views', () => {
  test('ci-job-order', async () => {
    const { container } = render(<CiJobOrder />)
    expect(screen.getAllByText('skipped')).toHaveLength(3)
    press('needs: one after another')
    expect(screen.getByText(/Runner time used: 6:20/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('ci-up-to-date', async () => {
    const { container } = render(<CiUpToDate />)
    press('Press Merge')
    expect(place('Branch main').getByText('red')).toBeVisible()
    press('Require branches to be up to date', 'Press Merge')
    expect(screen.getByText(/the branch is out of date/)).toBeVisible()
    press('Update the branch', 'Fix the call', 'Press Merge')
    expect(place('Branch main').getByText('green')).toBeVisible()
    expect(place('Branch main').getByText(/PR 8/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('ci-rebuild-digest', async () => {
    const { container } = render(<CiRebuildDigest />)
    press('Base image is updated', 'Build the same commit again')
    expect(place('Registry').getByText(/build 2 .* libssl 3.0.2/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('ci-action-pin', async () => {
    const { container } = render(<CiActionPin />)
    press('Someone moves the tag', 'Run the workflow')
    expect(screen.getByText('unknown code')).toBeVisible()
    fireEvent.click(screen.getAllByRole('radio')[1] as HTMLElement)
    press('Someone moves the tag', 'Run the workflow')
    expect(screen.getByText('reviewed code')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('ci-push-pull', async () => {
    const { container } = render(<CiPushPull />)
    expect(place('CI').getByText('credential for the cluster')).toBeVisible()
    fireEvent.click(radio('Pull: an agent deploys'))
    expect(place('Cluster').getByText('credential for the cluster')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })
})
