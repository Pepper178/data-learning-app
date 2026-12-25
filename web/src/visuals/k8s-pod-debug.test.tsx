import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import K8sPodDebug, { K8sBackoff, K8sCommandSources, K8sExitCodes, K8sRbac } from './k8s-pod-debug'
import { run, send, stateOf } from './kit/sim'
import { waitBefore } from './models/k8s-debug-views'
import {
  CASES,
  commandLine,
  COMMANDS,
  FIX_LABEL,
  hasProof,
  MACHINES,
  progress,
  STAGES,
  type CaseId,
  type Event,
} from './models/k8s-pod-debug'
import type { PredictEvent } from './models/predict-once'

type Any = Event | PredictEvent
const IDS = Object.keys(CASES) as CaseId[]
const after = (id: CaseId, ...events: Any[]) => stateOf(MACHINES[id], run(MACHINES[id], events))
const command = (c: (typeof COMMANDS)[number]): Event => ({ type: 'run', command: c })

describe.each(IDS)('k8s-pod-debug case %s', (id) => {
  const c = CASES[id]
  const machine = MACHINES[id]

  test('the output fits the terminal and the proof shows the stuck stage', () => {
    for (const r of COMMANDS) {
      expect(commandLine(r, c.pod).length).toBeLessThanOrEqual(34)
      for (const line of c.outputs[r].lines) expect(line.length, line).toBeLessThanOrEqual(34)
      const { passed } = c.outputs[r]
      if (passed) expect(STAGES.indexOf(passed)).toBeLessThan(STAGES.indexOf(c.stuckAt))
    }
    expect(c.outputs[c.proof].stuck).toBe(true)
    expect(c.fixes).toContain(c.fix)
  })

  test('Forward finds the proof and leaves the fix to the learner', () => {
    let history = run(machine, [])
    for (let i = 0; i < 12; i++)
      history = send(
        machine,
        history,
        machine.next(stateOf(machine, history)) ?? { type: 'predict', value: null },
      )
    const { s, question } = stateOf(machine, history)
    expect(hasProof(s)).toBe(true)
    expect(s.solved).toBe(false)
    expect(progress(s)[c.stuckAt]).toBe('stuck')
    if (id !== 'quota') expect(question?.revealed).toBe(true)
  })

  test('only the right fix solves it, and not before looking', () => {
    expect(send(machine, [], { type: 'fix', fix: c.fix })).toHaveLength(0)
    for (const fix of c.fixes) {
      const { s } = after(id, command('get'), { type: 'fix', fix })
      expect(s.solved).toBe(fix === c.fix)
      if (fix === c.fix) expect(new Set(Object.values(progress(s)))).toEqual(new Set(['passed']))
    }
  })
})

describe('small models', () => {
  test('the first restart is immediate, then the delay doubles from 10 s to at most 300 s', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(waitBefore)).toEqual([0, 10, 20, 40, 80, 160, 300, 300])
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))
const place = (name: string) => within(screen.getByRole('region', { name }))

describe('k8s-pod-debug visuals', () => {
  test('a wrong fix changes nothing; the clue leads to the right one', async () => {
    const { container } = render(<K8sPodDebug />)
    press('get pods', 'Skip', 'describe pod', FIX_LABEL.limit)
    expect(screen.getAllByText(/no proof of the cause/)).not.toHaveLength(0)
    press('logs --previous')
    expect(screen.getByText(/KeyError/)).toBeInTheDocument()
    press(FIX_LABEL.setting)
    expect(screen.getAllByText(/^Solved\./)).not.toHaveLength(0)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('another report starts another case', () => {
    render(<K8sPodDebug />)
    press('get pods')
    fireEvent.click(screen.getByRole('radio', { name: 'Month-end Job has no pod' }))
    expect(screen.getByText('# no command yet')).toBeInTheDocument()
    press('get events')
    expect(screen.getByText(/exceeded quota/)).toBeInTheDocument()
  })

  test('k8s-command-sources: logs opens only the newest file', async () => {
    const { container } = render(<K8sCommandSources />)
    expect(screen.queryByText(/BackOff/)).toBeNull()
    press('describe pod')
    expect(place('etcd, through the API server').getAllByText('read')).toHaveLength(3)
    press('logs')
    expect(place('Disk of the node').getAllByText('read')).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-backoff: crashes add waits, a healthy run clears them', async () => {
    const { container } = render(<K8sBackoff />)
    press('Crashes')
    expect(screen.getByText('at once')).toBeInTheDocument()
    press('Crashes', 'Crashes')
    expect(screen.getByText('20 s')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    press('Runs well for 10 minutes')
    expect(screen.getByText('no crash yet')).toBeInTheDocument()
  })

  test('k8s-exit-codes: 128 plus the signal', async () => {
    const { container } = render(<K8sExitCodes />)
    fireEvent.click(screen.getByRole('radio', { name: 'Node is drained' }))
    expect(screen.getByText(/Exit Code: 143/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('k8s-rbac: the Role counts only once it is bound', async () => {
    const { container } = render(<K8sRbac />)
    press('create role', 'auth can-i list')
    expect(screen.getByText('no: Forbidden')).toBeInTheDocument()
    press('create rolebinding', 'auth can-i list')
    expect(screen.getByText('yes')).toBeInTheDocument()
    press('auth can-i delete')
    expect(screen.getByText('no: Forbidden')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
