import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import BundleCiPipeline, {
  CommandEffects,
  FederationPolicy,
  TargetFromEvent,
} from './bundle-ci-pipeline'
import { button, place, playThrough, radio } from './dbx-test-kit'
import { run } from './kit/sim'
import { code, MACHINE, steps, type CiEvent } from './models/bundle-ci-pipeline'

const end = (...events: CiEvent[]) =>
  playThrough(MACHINE, events.length ? run(MACHINE, events) : []).s

describe('bundle-ci-pipeline model', () => {
  test('a run stops at the first failure', () => {
    const stop = (...events: CiEvent[]) => {
      const s = end(...events)
      return s.failed ? steps(s)[s.done - 1] : null
    }
    expect(stop()).toBeNull()
    expect(stop({ type: 'break' })).toBe('validate')
    expect(stop({ type: 'permission' }, { type: 'break' })).toBe('token')
    expect(stop({ type: 'fork' })).toBe('exchange')
    expect(stop({ type: 'auth' }, { type: 'leave' })).toBe('validate')
    expect(steps(end({ type: 'event' }))).not.toContain('run')
  })

  test('the marked line exists and code fits', () => {
    for (const s of [end(), end({ type: 'auth' }), end({ type: 'event' }, { type: 'fork' })]) {
      expect(code(s).current).toBeGreaterThanOrEqual(0)
      for (const line of code(s).lines) expect(line.length).toBeLessThanOrEqual(34)
    }
  })
})

test('the workflow names its environment and may read the code', () => {
  const { lines } = code(end())
  expect(lines).toContain('environment: dev')
  expect(lines).toContain('  contents: read')
  expect(code(end({ type: 'permission' })).lines).toContain('  contents: read')
})

describe('bundle-ci-pipeline visuals', () => {
  test('a fork gets no token', async () => {
    const user = userEvent.setup()
    const { container } = render(<BundleCiPipeline />)
    await user.click(button('Run in a fork'))
    await user.click(radio('Stops at the exchange'))
    await user.click(button('Lock in'))
    for (let i = 0; i < 4; i++) await user.click(button('Forward'))
    expect(place('Runner: steps').getByText('failed')).toBeInTheDocument()
    expect(place('Databricks dev workspace').getByText('unchanged')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const effects = render(<CommandEffects />)
    await user.click(radio('destroy'))
    expect(effects.getByText('removed')).toBeInTheDocument()
    effects.unmount()
    const where = render(<TargetFromEvent />)
    await user.click(radio('Merge to main'))
    expect(where.getByText(/it uses prod/)).toBeInTheDocument()
    where.unmount()
    const policy = render(<FederationPolicy />)
    expect(policy.getByText('refused')).toBeInTheDocument()
    await user.click(radio('acme/orders, prod'))
    expect(policy.getByText('token given')).toBeInTheDocument()
    expect(await seriousViolations(policy.container)).toEqual([])
  })
})
