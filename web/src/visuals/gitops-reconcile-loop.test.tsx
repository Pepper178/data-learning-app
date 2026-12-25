import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import GitopsReconcileLoop, {
  GitopsAgentLoop,
  GitopsAppRender,
  GitopsPollClock,
  GitopsSyncSwitches,
  GitopsTwoStatuses,
} from './gitops-reconcile-loop'
import { stateOf } from './kit/sim'
import {
  APPLIED,
  FOLDERS,
  healthOf,
  LOOP,
  reactions,
  waitFor,
  type LoopEvent,
  type LoopState,
} from './models/gitops-loop-views'
import {
  code,
  compare,
  currentLine,
  decide,
  differences,
  reconcile,
  sha,
  start,
  type Event,
  type Policy,
} from './models/gitops-reconcile-loop'

const POLICIES: Policy[] = [
  { mode: 'manual', selfHeal: false, prune: false },
  ...[false, true].flatMap((selfHeal) =>
    [false, true].map((prune) => ({ mode: 'automated' as const, selfHeal, prune })),
  ),
]
const EVENTS: Event[] = [
  { type: 'commit-replicas' },
  { type: 'commit-flags' },
  { type: 'scale' },
  { type: 'delete' },
  { type: 'poll' },
  { type: 'act' },
  { type: 'sync' },
]

describe('gitops-reconcile-loop model', () => {
  test.each(POLICIES)('$mode, selfHeal $selfHeal, prune $prune: the story ends as it must', (p) => {
    const { s, asked } = playThrough(reconcile(p))
    const deployment = p.mode === 'automated' && p.selfHeal ? 0 : 1
    const flags = p.mode === 'automated' && p.prune ? 0 : 1
    expect(differences(s)).toBe(deployment + flags)
    expect(asked).toBe(1)
  })

  test.each(POLICIES)('$mode, selfHeal $selfHeal, prune $prune: whatever the order', (p) => {
    const machine = reconcile(p)
    let layer = [machine.initial]
    for (let depth = 0; depth < 6; depth++) {
      const after = new Map<string, (typeof layer)[number]>()
      for (const state of layer)
        for (const e of EVENTS) {
          const out = machine.step(state, e)
          if (!out) continue
          const { s: a } = state
          const { s: b } = out.state
          after.set(JSON.stringify(out.state), out.state)
          expect(out.note).not.toMatch(/undefined|null|: \.|NaN/)
          if (e.type === 'act') {
            // Argo CD never acts without a policy, never prunes without prune.
            if (p.mode === 'manual') expect(b.live).toEqual(a.live)
            if (a.live.flags && !b.live.flags) expect(p.prune).toBe(true)
            if (p.selfHeal && p.prune) expect(differences(b)).toBe(0)
            // A live change alone needs selfHeal.
            if (a.synced === a.seen.rev && !p.selfHeal) expect(b.live).toEqual(a.live)
          }
          if (e.type === 'sync') expect(differences(b)).toBe(0)
          // The answer that is shown is what the act does.
          const q = out.state.question
          if (e.type === 'act' && q?.revealed && !state.question?.revealed)
            expect(q.answer).toMatch(new RegExp(`^${b.live.replicas},`))
          if (q) expect(q.options).toContain(q.answer)
        }
      layer = [...after.values()].slice(0, 1500)
    }
  })

  test('a leftover object alone starts no automated sync without prune', () => {
    const s = start({ mode: 'automated', selfHeal: true, prune: false })
    const git = { ...s.git, rev: 1, flags: false }
    expect(decide({ ...s, git, seen: git })).toBe('report')
    expect(compare(git, s.live)['ConfigMap orders-flags']).toBe('extra')
  })

  test('code fits, the marked line exists, and commit ids differ', () => {
    for (const p of POLICIES) {
      for (const line of code(p)) expect(line.length).toBeLessThanOrEqual(34)
      const machine = reconcile(p)
      const { history } = playThrough(machine)
      history.forEach((h, i) => {
        if (h.event.type === 'predict') return
        const line = currentLine(stateOf(machine, history.slice(0, i)).s, h.event)
        if (line !== undefined) expect(code(p)[line]).toBeDefined()
      })
    }
    expect(new Set(Array.from({ length: 200 }, (_, i) => sha(i))).size).toBe(200)
    expect(sha(7)).toMatch(/^[0-9a-f]{7}$/)
  })
})

describe('small models', () => {
  test('the agent always ends with what Git says', () => {
    for (const s of reachable<LoopState, LoopEvent>(LOOP, [{ type: 'edit' }, { type: 'loop' }]))
      expect(LOOP.step(s, { type: 'loop' })?.state.live).toBe(s.commits.at(-1))
  })

  test('health follows the Deployment status', () => {
    expect(healthOf({ replicas: 3, updated: 1, available: 1, overdue: true })).toBe('Degraded')
    expect(healthOf({ replicas: 3, updated: 1, available: 1 })).toBe('Progressing')
    expect(healthOf({ replicas: 3, updated: 3, available: 3 })).toBe('Healthy')
  })

  test('a protected volume stays; waiting is 0 to 180 s; code fits', () => {
    expect(reactions({ selfHeal: true, prune: true }).map((r) => r.undone)).toEqual([
      true,
      true,
      true,
      false,
    ])
    expect(waitFor(0)).toEqual({ least: 120, most: 180 })
    for (const f of Object.values(FOLDERS))
      for (const line of [...f.lines, ...APPLIED]) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))

describe('gitops-reconcile-loop visuals', () => {
  test('the learner predicts, and selfHeal and prune change the result', async () => {
    const { container } = render(<GitopsReconcileLoop />)
    press('Forward', 'Forward', 'Forward', 'kubectl scale --replicas=5')
    fireEvent.click(radio('3, as Git says'))
    press('Lock in', 'Forward')
    expect(container.querySelector('.predict')).toHaveTextContent('Result: 5, as set by hand')
    for (let i = 0; i < 6; i++) press('Forward')
    expect(readout('resources that differ')).toBe('2')
    expect(readout('health: does it work?')).toBe('Missing')
    press('argocd app sync --prune')
    expect(readout('resources that differ')).toBe('0')
    press('selfHeal', 'prune', 'kubectl delete deploy', 'Forward')
    expect(place('Cluster, namespace orders').getByText(/Deployment orders-api/)).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('manual sync changes nothing until someone syncs', () => {
    render(<GitopsReconcileLoop />)
    fireEvent.click(radio('Manual sync'))
    expect(screen.queryByRole('button', { name: 'selfHeal' })).not.toBeInTheDocument()
    press('Commit: replicas 3', 'argocd app get --refresh', 'Forward')
    expect(readout('sync: does the cluster match the commit Argo CD has seen?')).toBe('OutOfSync')
    press('argocd app sync --prune')
    expect(readout('sync: does the cluster match the commit Argo CD has seen?')).toBe('Synced')
  })

  test('gitops-agent-loop', async () => {
    const { container } = render(<GitopsAgentLoop />)
    press('Edit the cluster by hand')
    expect(place('Cluster').getByText('debug')).toBeVisible()
    press('Agent looks again')
    expect(place('Cluster').getByText('info')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-app-render', async () => {
    const { container } = render(<GitopsAppRender />)
    fireEvent.click(radio('Chart.yaml'))
    expect(screen.getByText('$ helm template geo-api .')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-two-statuses', async () => {
    const { container } = render(<GitopsTwoStatuses />)
    expect(screen.getByText('OutOfSync')).toBeVisible()
    expect(screen.getByText('Healthy')).toBeVisible()
    fireEvent.click(radio('Pods lose their database'))
    expect(screen.getByText('Synced')).toBeVisible()
    expect(screen.getByText('Progressing')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-sync-switches', async () => {
    const { container } = render(<GitopsSyncSwitches />)
    expect(screen.getByText('stays, needs pruning')).toBeVisible()
    press('selfHeal', 'prune')
    expect(screen.getByText('undone in seconds')).toBeVisible()
    expect(screen.getByText('deleted')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-poll-clock', async () => {
    const { container } = render(<GitopsPollClock />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '20' } })
    expect(screen.getByText(/waits 100 to 160 s/)).toBeVisible()
    press('Git webhook')
    expect(screen.getByText('09:00:20 · Git calls Argo CD')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })
})

test('a live edit in the examples touches a field that Git always sets', () => {
  // An env var that Git does not list is no difference for Argo CD, so it would not be undone.
  expect(reactions({ selfHeal: true, prune: true })[1]?.change).toBe('kubectl set image on dq-api')
})

test('one replica is not "1 replicas"', () => {
  const machine = reconcile({ mode: 'manual', selfHeal: false, prune: false })
  const once = machine.step(machine.initial, { type: 'scale' })
  const twice = once && machine.step(once.state, { type: 'scale' })
  expect(twice?.note).toContain('wants 1 replica,')
})
