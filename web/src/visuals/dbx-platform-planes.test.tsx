import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import DbxPlatformPlanes, {
  PlaneJobs,
  StopCompute,
  ThreeGrants,
  WhoseMachines,
} from './dbx-platform-planes'
import { button, place, playThrough, radio, readout } from './dbx-test-kit'
import { run, send, stateOf } from './kit/sim'
import { CODE, MACHINE, type PlanesEvent } from './models/dbx-platform-planes'

const go: PlanesEvent = { type: 'go' }
const after = (...events: PlanesEvent[]) => stateOf(MACHINE, run(MACHINE, events)).s

describe('dbx-platform-planes model', () => {
  test('Forward asks once and ends with the result, on both kinds of compute', () => {
    expect(playThrough(MACHINE)).toMatchObject({ asked: 1, s: { stage: 'done', readGb: 60 } })
    const s = after({ type: 'set', compute: 'serverless' }, go, go, go, go, go, go)
    expect(s).toMatchObject({ stage: 'done', readGb: 60 })
    for (const line of CODE) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('nothing is read without the grant, on any compute', () => {
    for (const compute of ['classic', 'serverless'] as const) {
      const first: PlanesEvent[] = compute === 'classic' ? [] : [{ type: 'set', compute }]
      const s = after(...first, { type: 'grant' }, go, go, go)
      expect(s).toMatchObject({ stage: 'denied', readGb: 0 })
    }
    expect(after({ type: 'grant' }, go, go, go, { type: 'grant' }, go, go, go).stage).toBe(
      'allowed',
    )
  })

  test('a grant after a refusal clears the refusal', () => {
    const s = after({ type: 'grant' }, go, go, go, { type: 'grant' })
    expect(s).toMatchObject({ stage: 'idle', granted: true })
  })

  test('a query that waits to run has read nothing', () => {
    const done: PlanesEvent[] = [go, go, go, go, go, go]
    expect(after(...done, { type: 'grant' })).toMatchObject({ stage: 'idle', readGb: 0 })
  })

  test('a lost worker costs a second read, not data', () => {
    const lost = after(go, go, go, go, { type: 'lose' }, go)
    expect(lost).toMatchObject({ stage: 'read', lost: false, readGb: 90 })
  })

  test('no new query without the control plane', () => {
    const history = run(MACHINE, [{ type: 'control' }])
    expect(send(MACHINE, history, go)).toBe(history)
    expect(MACHINE.next(stateOf(MACHINE, history))).toBeNull()
  })
})

describe('dbx-platform-planes visual', () => {
  test('follow the query, lose a worker', async () => {
    const user = userEvent.setup()
    const { container } = render(<DbxPlatformPlanes />)
    await user.click(radio('Serverless'))
    await user.click(button('Forward'))
    await user.click(button('Forward'))
    await user.click(radio('Ask Unity Catalog about the table'))
    await user.click(button('Lock in'))
    await user.click(button('Forward'))
    expect(place('Control plane').getByText('allowed')).toBeInTheDocument()
    await user.click(button('Forward'))
    await user.click(button('Lose worker 2'))
    expect(place('Compute plane').getByText('lost')).toBeInTheDocument()
    expect(button('Control plane goes away')).toHaveAttribute('aria-disabled', 'true')
    for (let i = 0; i < 3; i++) await user.click(button('Forward'))
    expect(readout('read by the compute')).toBe('90 GB')
    expect(place('Your browser').getByText('40 rows')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})

describe('small views of the Learn steps', () => {
  test('only data work reaches the compute plane', async () => {
    const user = userEvent.setup()
    const { container } = render(<PlaneJobs />)
    expect(place('Compute plane').getByText('nothing to do')).toBeInTheDocument()
    await user.click(radio('Write daily_sales'))
    expect(place('Compute plane').getByText(/writes the new files/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('serverless machines are in the other account', async () => {
    const user = userEvent.setup()
    const { container } = render(<WhoseMachines />)
    await user.click(radio('Serverless SQL warehouse'))
    expect(place('Your cloud account').getByText('no machines')).toBeInTheDocument()
    expect(
      place('Databricks account').getByText('machines of the serverless SQL warehouse'),
    ).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('memory ends with the cluster, tables do not', async () => {
    const user = userEvent.setup()
    const { container } = render(<StopCompute />)
    await user.click(button('Count per country'))
    await user.click(button('Write it as a table'))
    await user.click(button('Stop the cluster'))
    expect(place('Memory of the cluster').getByText('nothing')).toBeInTheDocument()
    expect(place('Cloud storage').getByText('order_counts')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('each level needs its grant', async () => {
    const user = userEvent.setup()
    const { container } = render(<ThreeGrants />)
    expect(
      screen.getByText(
        'Refused. Lan still needs USE CATALOG on main and USE SCHEMA on main.sales.',
      ),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'USE CATALOG' }))
    await user.click(screen.getByRole('checkbox', { name: 'USE SCHEMA' }))
    expect(screen.getByText(/^Allowed/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
