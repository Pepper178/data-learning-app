import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import DsRequestPath, {
  DsEntryRoutes,
  DsNoTimeout,
  DsPartialFailure,
  DsSharedOrOwn,
  DsWhereItLives,
} from './ds-request-path'
import { failed, FACTS, WAIT, type WaitEvent } from './models/ds-architecture-views'
import {
  CODE,
  holders,
  MACHINE,
  STOPPABLE,
  type Kind,
  type RequestEvent,
  type Stoppable,
} from './models/ds-request-path'
import type { PredictEvent } from './models/predict-once'
import { registry } from './registry'

type Event = RequestEvent | PredictEvent
const SKIP: Event = { type: 'predict', value: null }

/** The result of one request with these services stopped. */
function result(kind: Kind, ...down: Stoppable[]) {
  let s = MACHINE.initial
  const events: Event[] = [
    ...down.map((service): Event => ({ type: 'toggle', service })),
    { type: 'send', kind },
    ...Array<Event>(12).fill({ type: 'call' }),
  ]
  for (const e of events) s = MACHINE.step(s, e)?.state ?? s
  return s.s.req?.status
}

describe('ds-request-path model', () => {
  test.each([
    ['silo', ['fails', 'works', 'fails']],
    ['postgres', ['fails', 'fails', 'fails']],
    ['polaris', ['fails', 'works', 'fails']],
    ['starrocks-fe', ['fails', 'works', 'fails']],
    ['traefik', ['fails', 'fails', 'works']],
  ] as const)('without %s', (down, expected) => {
    expect((['dashboard', 'airflow', 'dbt'] as const).map((k) => result(k, down))).toEqual(expected)
  })

  test('holds in every reachable state', () => {
    const events: Event[] = [
      { type: 'call' },
      SKIP,
      ...(['dashboard', 'airflow', 'dbt'] as const).map((kind): Event => ({ type: 'send', kind })),
      ...STOPPABLE.map((service): Event => ({ type: 'toggle', service })),
    ]
    // One service down at a time, and no further than the first revealed prediction.
    const small: typeof MACHINE = {
      ...MACHINE,
      step: (s, e) => {
        const out = s.question?.revealed ? null : MACHINE.step(s, e)
        return out && out.state.s.down.length > 1 ? null : out
      },
    }
    for (const state of reachable(small, events, 60_000)) {
      const { s, question: q } = state
      // A stopped service never holds a request.
      for (const x of holders(s)) expect(s.down).not.toContain(x)
      if (q?.revealed === false) expect(s.req?.status).toBe('running')
      if (q?.revealed) expect(q.answer).toBe(s.req?.status === 'works' ? 'It works' : 'It fails')
      toEnd(MACHINE, state, SKIP)
    }
    for (const line of CODE) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const region = (name: string) => within(screen.getByRole('region', { name }))

test('ds-request-path: the guided run breaks dashboards and still opens Airflow', () => {
  render(<DsRequestPath />)
  for (let i = 0; i < 7; i++) click('Forward')
  expect(region('Apps').getByText('waits for starrocks-fe')).toBeInTheDocument()
  for (let i = 0; i < 5; i++) click('Forward')
  expect(button('Start silo')).toBeInTheDocument()
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
  pick('It works')
  click('Lock in')
  for (let i = 0; i < 8; i++) click('Forward')
  expect(screen.getByRole('status')).toHaveTextContent('You said: It works. Result: It fails.')
  expect(screen.getByRole('row', { name: 'dashboard ✕ fails' })).toBeInTheDocument()
  for (let i = 0; i < 5; i++) click('Forward')
  expect(screen.getByRole('row', { name: 'Airflow UI ✓ works' })).toBeInTheDocument()
  expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
})

test('ds-request-path: only a service that holds the request breaks it at once', () => {
  render(<DsRequestPath />)
  for (let i = 0; i < 3; i++) click('Forward')
  click('Stop polaris')
  expect(region('Who asks').queryByText('error')).toBeNull()
  click('Stop traefik')
  expect(region('Who asks').getByText('error')).toBeInTheDocument()
})

describe('small views for the Learn steps', () => {
  test.each([
    ['ds-where-it-lives', DsWhereItLives],
    ['ds-partial-failure', DsPartialFailure],
    ['ds-shared-or-own', DsSharedOrOwn],
    ['ds-entry-routes', DsEntryRoutes],
    ['ds-no-timeout', DsNoTimeout],
  ] as const)('%s has its text alternative and no serious axe issues', async (id, View) => {
    const { container } = render(<View />)
    expect(screen.getByRole('figure', { name: registry[id].title })).toHaveAccessibleDescription(
      registry[id].description,
    )
    expect(await seriousViolations(container)).toEqual([])
  })

  test('StarRocks learns about Polaris only by calling it', () => {
    render(<DsPartialFailure />)
    click('StarRocks calls Polaris')
    click('Stop Polaris')
    expect(region('starrocks-fe').getByText(/answered my last call/)).toBeInTheDocument()
    click('StarRocks calls Polaris')
    expect(region('starrocks-fe').getByText(/could not connect/)).toBeInTheDocument()
  })

  test('a shared server loses every bucket, separate ones lose one', () => {
    render(<DsSharedOrOwn />)
    click('Stop one server')
    expect(screen.getByText('3 of 3')).toBeInTheDocument()
    click('Use three servers')
    click('Stop one server')
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
  })

  test('without Traefik browsers fail and dbt works', () => {
    render(<DsEntryRoutes />)
    click('Stop Traefik')
    click('Open /metabase')
    expect(screen.queryByText('got the call')).toBeNull()
    click('dbt runs a query')
    expect(screen.getByText('got the call')).toBeInTheDocument()
  })

  test('only a timeout ends the wait', () => {
    const events: WaitEvent[] = [{ type: 'wait' }, { type: 'timeout' }]
    for (const s of reachable(WAIT, events)) expect(failed(s)).toBe(s.timeout && s.min > 0)
    for (const f of Object.values(FACTS))
      for (const line of f.lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

test('the catalog URL stays in one piece when the shell joins the lines', () => {
  const command = FACTS.pointer.lines.slice(0, 2).join('\n').replace('\\\n', '')
  expect(command).toBe('$ curl "$CATALOG/namespaces/marts/tables/fct_orders"')
})
