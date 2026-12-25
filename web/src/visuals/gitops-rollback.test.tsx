import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import GitopsRollback, {
  GitopsExternalSecret,
  GitopsSealedSecret,
  GitopsSyncWindow,
  GitopsTagDigest,
  GitopsUndoScope,
} from './gitops-rollback'
import { run, stateOf } from './kit/sim'
import { BAD, code, GOOD, head, ROLLBACK, syncStatus, type Event } from './models/gitops-rollback'
import {
  blocked,
  dayTime,
  digest,
  FETCH,
  LAST_HOUR,
  pullMachine,
  undo,
  type FetchEvent,
  type FetchState,
} from './models/gitops-secret-views'

const EVENTS: Event[] = [
  { type: 'kubectl' },
  { type: 'rollback' },
  { type: 'revert' },
  { type: 'unrelated' },
  { type: 'toggle-auto' },
  { type: 'poll' },
  { type: 'act' },
  { type: 'sync' },
]
const after = (...types: Event['type'][]) =>
  stateOf(
    ROLLBACK,
    run(
      ROLLBACK,
      types.map((type) => ({ type })),
    ),
  ).s

describe('gitops-rollback model', () => {
  test('Forward tries all three ways and ends on the good tag, in Git and in the cluster', () => {
    const { s, asked } = playThrough(ROLLBACK)
    expect(asked).toBe(1)
    expect([head(s).tag, s.live.tag, syncStatus(s)]).toEqual([GOOD, GOOD, 'Synced'])
    expect(s.did).toEqual(['kubectl', 'rollback', 'revert', 'unrelated'])
  })

  test('only a commit lasts under auto-sync', () => {
    expect(after('kubectl', 'act').live.tag).toBe(BAD)
    expect(after('rollback').live.tag).toBe(BAD)
    expect(after('revert', 'poll', 'act').live.tag).toBe(GOOD)
  })

  test('without automated sync, a revert fixes Git and waits for a manual sync', () => {
    const waiting = after('toggle-auto', 'act', 'revert', 'poll', 'act')
    expect([head(waiting).tag, waiting.live.tag]).toEqual([GOOD, BAD])
    expect(after('toggle-auto', 'act', 'revert', 'sync').live.tag).toBe(GOOD)
  })

  test('a rollback lasts until auto-sync is on again, and gets its own history entry', () => {
    const back = after('toggle-auto', 'act', 'rollback')
    expect(back.live.tag).toBe(GOOD)
    expect(syncStatus(back)).toBe('OutOfSync')
    expect(back.history.at(-1)).toEqual({ id: 43, commit: 'b7e20a1' })
    expect(after('toggle-auto', 'act', 'rollback', 'toggle-auto', 'act').live.tag).toBe(BAD)
  })

  test('a self-heal gets no history entry', () => {
    expect(after('kubectl', 'act').history).toHaveLength(2)
  })

  test('whatever the order, the shown answer comes true and only syncs change the cluster', () => {
    let layer = [ROLLBACK.initial]
    for (let depth = 0; depth < 6; depth++) {
      const found = new Map<string, (typeof layer)[number]>()
      for (const state of layer)
        for (const e of EVENTS) {
          const out = ROLLBACK.step(state, e)
          if (!out) continue
          found.set(JSON.stringify(out.state), out.state)
          const { s: a, question } = state
          const { s: b } = out.state
          if (e.type === 'act') {
            if (a.auto) expect(syncStatus(b)).toBe('Synced')
            else expect(b.live).toEqual(a.live)
            const q = out.state.question
            if (q?.revealed && !question?.revealed) expect(q.answer).toContain(b.live.tag)
          }
          if (['revert', 'unrelated', 'poll', 'toggle-auto'].includes(e.type))
            expect(b.live).toEqual(a.live)
          for (const line of code(b)) expect(line.length).toBeLessThanOrEqual(34)
        }
      layer = [...found.values()].slice(0, 1500)
    }
  })
})

describe('small models', () => {
  test('a digest always gives the tested build; a tag gives the newest', () => {
    for (const pin of ['tag', 'digest'] as const) {
      const machine = pullMachine(pin)
      const s = stateOf(machine, run(machine, [{ type: 'push' }, { type: 'move' }]))
      expect(s.pods.map((p) => p.build)).toEqual([1, pin === 'tag' ? 2 : 1])
    }
    expect(new Set([1, 2, 3, 4, 5].map(digest)).size).toBe(5)
  })

  test('a copy is never newer than its source', () => {
    const events: FetchEvent[] = [{ type: 'refresh' }, { type: 'mount' }]
    const [start] = run<FetchState, FetchEvent>(FETCH, [{ type: 'rotate' }])
    if (!start) throw new Error('no state')
    for (const s of reachable<FetchState, FetchEvent>({ ...FETCH, initial: start.state }, events)) {
      expect(s.secret).toBeLessThanOrEqual(s.vault)
      expect(s.file).toBeLessThanOrEqual(s.secret)
    }
  })

  test('a revert keeps the later change; a rollback loses it', () => {
    expect(undo('revert')).toMatchObject({
      git: { memory: '512Mi', replicas: 4 },
      live: { memory: '512Mi', replicas: 4 },
    })
    expect(undo('rollback')).toMatchObject({
      git: { memory: '64Mi', replicas: 4 },
      live: { memory: '512Mi', replicas: 2 },
    })
  })

  test('the window is open for 64 hours, from Friday 18:00 to Monday 10:00', () => {
    const hours = Array.from({ length: LAST_HOUR + 1 }, (_, h) => h).filter(blocked)
    expect(hours).toHaveLength(64)
    expect(dayTime(hours[0] ?? 0)).toBe('Fri 18:00')
    expect(dayTime((hours.at(-1) ?? 0) + 1)).toBe('Mon 10:00')
  })
})

const press = (...names: string[]) => names.forEach((name) => fireEvent.click(button(name)))

describe('gitops-rollback visuals', () => {
  test('the learner predicts that self-heal brings the bad tag back', async () => {
    const { container } = render(<GitopsRollback />)
    press('kubectl rollout undo')
    fireEvent.click(radio(`${GOOD}, the good one`))
    press('Lock in', 'Forward')
    expect(container.querySelector('.predict')).toHaveTextContent(`Result: ${BAD}`)
    press('argocd app rollback 41')
    expect(screen.getAllByText(/Refused: rollback cannot be initiated/)[0]).toBeVisible()
    press('git revert, then push', 'Forward', 'Forward')
    expect(readout('health of the Deployment')).toBe('Healthy')
    expect(readout('Git holds the good tag')).toBe('yes')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-sealed-secret', async () => {
    const { container } = render(<GitopsSealedSecret />)
    expect(button('Controller decrypts it')).toHaveAttribute('aria-disabled', 'true')
    press('kubeseal, then commit', 'Read the file in Git', 'Argo CD applies it')
    expect(place('Cluster').queryByText(/geo-7731/)).not.toBeInTheDocument()
    press('Controller decrypts it')
    expect(place('Cluster').getByText(/geo-7731/)).toBeVisible()
    expect(place('Git').queryByText(/geo-7731/)).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-external-secret', async () => {
    const { container } = render(<GitopsExternalSecret />)
    press('Rotate in Vault')
    expect(button('Kubelet updates the file')).toHaveAttribute('aria-disabled', 'true')
    press('refreshInterval is over', 'Kubelet updates the file')
    expect(place('Pod geo-api').getByText('tok-2')).toBeVisible()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-tag-digest', async () => {
    const { container } = render(<GitopsTagDigest />)
    press('Push the tag again', 'A pod moves to a new node')
    expect(screen.getByText('not tested')).toBeVisible()
    fireEvent.click(radio('digest'))
    press('Push the tag again', 'A pod moves to a new node')
    expect(screen.queryByText('not tested')).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-undo-scope', async () => {
    const { container } = render(<GitopsUndoScope />)
    expect(screen.getByText('too low')).toBeVisible()
    fireEvent.click(radio('argocd app rollback'))
    expect(screen.getByText('OutOfSync')).toBeVisible()
    fireEvent.click(radio('git revert e19b6a8'))
    expect(screen.queryByText('OutOfSync')).not.toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('gitops-sync-window', async () => {
    const { container } = render(<GitopsSyncWindow />)
    expect(screen.queryByText('blocked')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '6' } })
    expect(screen.getAllByText('blocked')).toHaveLength(1)
    press('manualSync: true')
    expect(screen.getAllByText('blocked')).toHaveLength(2)
    expect(await seriousViolations(container)).toEqual([])
  })
})

test('a rollback does not ask for a fix that Git already has', () => {
  const state = stateOf(ROLLBACK, run(ROLLBACK, [{ type: 'toggle-auto' }, { type: 'revert' }]))
  const note = ROLLBACK.step(state, { type: 'rollback' })?.note
  expect(note).toContain('OutOfSync')
  expect(note).not.toMatch(/until Git is fixed|Git has not changed/)
})
