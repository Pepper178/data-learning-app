import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowXcomSize, {
  AirflowConnectionLookup,
  AirflowPassReference,
  AirflowTaskflowCall,
} from './airflow-xcom-size'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  code,
  CONFIG,
  databaseBytes,
  JSONB_LIMIT,
  THRESHOLD,
  VALUES,
  xcomMachine,
  type Return,
  type XcomConfig,
  type XcomEvent,
} from './models/airflow-xcom-size'
import { CALL_CODE, lookup } from './models/airflow-xcom-views'

const RETURNS = Object.keys(VALUES) as Return[]
const CONFIGS: XcomConfig[] = RETURNS.flatMap((value) =>
  (['database', 'object'] as const).map((backend) => ({ value, backend })),
)
const EVENTS: XcomEvent[] = (['compute', 'push', 'pull', 'finish', 'day', 'kill'] as const).map(
  (type) => ({ type }),
)

describe('model', () => {
  test.each(CONFIGS)('$value in $backend: a stored value survives every worker', (c) => {
    for (const { s } of reachable(xcomMachine(c), EVENTS)) {
      expect(s.row !== null).toBe(s.extract === 'success')
      if (s.load === 'running' || s.load === 'success') expect(s.row).not.toBeNull()
      if (s.row) expect(s.row.bytes).toBeLessThanOrEqual(JSONB_LIMIT)
      if (s.row && c.backend === 'object') expect(s.row.bytes).toBeLessThan(THRESHOLD)
      if (s.memory) expect(s[s.memory]).toBe('running')
    }
  })

  test('4 million rows an hour are 4.8 GB a day in the default backend', () => {
    const end = (c: XcomConfig) => {
      const machine = xcomMachine(c)
      return toEnd(machine, machine.initial, { type: 'predict', value: null }).s
    }
    expect(databaseBytes(end({ value: 'rows', backend: 'database' }))).toBe(4.8e9)
    expect(databaseBytes(end({ value: 'rows', backend: 'object' }))).toBeLessThan(1000)
    expect(end({ value: 'huge', backend: 'database' })).toMatchObject({
      extract: 'failed',
      load: 'upstream_failed',
    })
    expect(end({ value: 'huge', backend: 'object' }).load).toBe('success')
  })

  test('the first place that defines the connection wins', () => {
    const results = (...ids: ('vault' | 'env' | 'database')[]) =>
      lookup(new Set(ids)).map((s) => s.result)
    expect(results('env', 'database')).toEqual(['not here', 'found', 'not asked'])
    expect(results('vault', 'database')).toEqual(['found', 'not asked', 'not asked'])
    expect(results()).toEqual(['not here', 'not here', 'not here'])
  })

  test('code fits 34 columns', () => {
    const lines = [...RETURNS.flatMap(code), ...Object.values(CONFIG).flat(), ...CALL_CODE]
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const click = async (...names: string[]) => {
  for (const name of names) await userEvent.click(screen.getByRole('button', { name }))
}
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))

test('a path is stored in the row and survives the worker of load', async () => {
  const { container } = render(<AirflowXcomSize />)
  await click('Forward', 'Skip', 'Forward', 'Forward')
  expect(place('Worker 1').getByText('nothing in memory')).toBeInTheDocument()
  await click('Kill worker 2')
  expect(place('Metadata database').getByText(/s3:\/\/lake\/clicks/)).toBeInTheDocument()
  await click('Forward')
  expect(place('Worker 2').getByText('in memory')).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
})

test('object storage keeps large values out of the database', async () => {
  render(<AirflowXcomSize />)
  await pick('40 million rows')
  await click('Forward')
  await pick('Nothing, the write fails')
  await click('Lock in', 'Forward')
  expect(screen.getByText(/You predicted it/)).toBeInTheDocument()
  await pick('Object storage')
  await click('Forward', 'Skip', 'Forward')
  expect(place('Object storage').getByText('2.0 GB')).toBeInTheDocument()
})

describe('small views', () => {
  test('parsing makes a placeholder and runs no body', async () => {
    render(<AirflowTaskflowCall />)
    await click('Parse the file')
    expect(place('Worker').getByText('no task has run')).toBeInTheDocument()
    await click('count_rows runs', 'check runs')
    expect(place('Worker').getByText('check got n = 1250')).toBeInTheDocument()
  })

  test('a path stays small when the data grows', async () => {
    render(<AirflowPassReference />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(place('XCom row in the database').getByText('60 MB')).toBeInTheDocument()
    await pick('return path')
    expect(place('XCom row in the database').getByText('32 bytes')).toBeInTheDocument()
    expect(place('Object storage').getByText('60 MB')).toBeInTheDocument()
  })

  test('Vault wins over the environment', async () => {
    const { container } = render(<AirflowConnectionLookup />)
    expect(screen.getByText(/found: pg-test/)).toBeInTheDocument()
    await click('Vault')
    expect(screen.getByText(/found: pg-prod/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
