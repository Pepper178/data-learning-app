import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import AirflowTriggerRules, {
  AirflowBranchSkip,
  AirflowMappedTasks,
  AirflowPastDependency,
  AirflowRuleTable,
} from './airflow-trigger-rules'
import { seriousViolations } from '../test/axe'
import { reachable, toEnd } from '../test/reachable'
import {
  code,
  graphMachine,
  RULES,
  runState,
  verdict,
  type End,
  type GraphConfig,
  type GraphEvent,
  type Rule,
  type TaskState,
} from './models/airflow-trigger-rules'

const ENDS: End[] = ['success', 'failed', 'skipped']
const CONFIGS: GraphConfig[] = RULES.flatMap((rule) =>
  ENDS.flatMap((eu) => ENDS.map((us) => ({ eu, us, rule }))),
)
const EVENTS: GraphEvent[] = (['decide', 'end', 'failReport'] as const).map((type) => ({ type }))
const SKIP = { type: 'predict', value: null } as const
const end = (c: GraphConfig) => {
  const machine = graphMachine(c)
  return toEnd(machine, machine.initial, SKIP).s
}

describe('model', () => {
  test('each rule gives the state Airflow gives', () => {
    const table: [Rule, TaskState[], string][] = [
      ['all_success', ['success', 'success'], 'run'],
      ['all_success', ['success', 'running'], 'wait'],
      ['all_success', ['failed', 'running'], 'upstream_failed'],
      ['all_success', ['skipped', 'running'], 'skipped'],
      ['all_success', ['upstream_failed', 'skipped'], 'upstream_failed'],
      ['all_done', ['failed', 'running'], 'wait'],
      ['all_done', ['failed', 'skipped'], 'run'],
      ['one_failed', ['failed', 'running'], 'run'],
      ['one_failed', ['success', 'skipped'], 'skipped'],
      ['none_failed', ['skipped', 'skipped'], 'run'],
      ['none_failed', ['failed', 'running'], 'upstream_failed'],
      ['none_failed_min_one_success', ['success', 'skipped'], 'run'],
      ['none_failed_min_one_success', ['skipped', 'skipped'], 'skipped'],
      ['always', ['none', 'none'], 'run'],
    ]
    for (const [rule, ups, expected] of table) expect(verdict(rule, ups)).toBe(expected)
  })

  test('an early start or failure holds, whatever the other upstream task does later', () => {
    for (const rule of RULES)
      for (const first of ENDS) {
        const early = verdict(rule, [first, 'running'])
        // An early skip is different: with all_success a later failure would have won.
        if (early !== 'wait' && early !== 'skipped')
          for (const second of ENDS) expect(verdict(rule, [first, second])).toBe(early)
      }
  })

  test('every run ends, cleanup always runs, and only the leaves decide the run', () => {
    for (const c of CONFIGS) {
      const s = end(c)
      expect(runState(s)).toBe(
        ['failed', 'upstream_failed'].includes(s.publish) ? 'failed' : 'success',
      )
      expect(s.cleanup).toBe('success')
      for (const { s: any } of reachable(graphMachine(c), EVENTS))
        if (any.publish === 'success') expect(any.report).toBe('success')
    }
  })

  test('all_done hides a failed load behind a successful run', () => {
    const s = end({ eu: 'failed', us: 'success', rule: 'all_done' })
    expect(s.load_eu).toBe('failed')
    expect(runState(s)).toBe('success')
  })

  test('code fits 34 columns', () => {
    for (const line of RULES.flatMap(code)) expect(line.length).toBeLessThanOrEqual(34)
  })
})

const click = async (...names: string[]) => {
  for (const name of names) await userEvent.click(screen.getByRole('button', { name }))
}
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const task = (name: string) => screen.getByText(name).closest('[data-token]')

test('a failure spreads before the other load has ended', async () => {
  const { container } = render(<AirflowTriggerRules />)
  await click('Forward', 'Forward', 'Forward', 'Forward')
  await pick('It is skipped')
  await click('Lock in', 'Forward')
  expect(screen.getByText(/You said: It is skipped/)).toBeInTheDocument()
  expect(task('report')).toHaveTextContent('upstream_failed')
  expect(task('load_us')).toHaveTextContent('running')
  await click('Forward')
  expect(task('publish')).toHaveTextContent('upstream_failed')
  expect(task('cleanup')).toHaveTextContent('running')
  expect(await seriousViolations(container)).toEqual([])
})

test('always does not wait for the loads', async () => {
  render(<AirflowTriggerRules />)
  await pick('always')
  await click('Forward')
  expect(task('report')).toHaveTextContent('running')
  await click('report fails while it runs')
  expect(task('report')).toHaveTextContent('failed')
})

describe('small views', () => {
  test('one failure decides all rules but all_done', async () => {
    render(<AirflowRuleTable />)
    expect(screen.getAllByText('waits')).toHaveLength(5)
    await click('check_prices fails')
    expect(task('all_done')).toHaveTextContent('waits')
    expect(screen.getAllByText('waits')).toHaveLength(1)
  })

  test('the skip spreads down the branch that was not picked', async () => {
    const { container } = render(<AirflowBranchSkip />)
    expect(task('index_json')).toHaveTextContent('skipped')
    await pick('both ids, as a list')
    expect(task('index_json')).toHaveTextContent('success')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('only the failed instance runs again; no files means skipped', async () => {
    render(<AirflowMappedTasks />)
    await click('It finds 3 files', 'Run the instances', 'Retry load [1]')
    expect(place('Instances of load').getByText('load [1], try 2')).toBeInTheDocument()
    expect(place('Instances of load').getByText('load [0]')).toBeInTheDocument()
    await click('Reset', 'It finds no files')
    expect(place('Instances of load').getByText('skipped')).toBeInTheDocument()
  })

  test('without depends_on_past the later balance is wrong', async () => {
    render(<AirflowPastDependency />)
    await click('The next day comes', 'The next day comes')
    expect(screen.getByText(/waits for the day before/)).toBeInTheDocument()
    await click('Repair 2 Dec and clear it')
    expect(screen.getByText('balance 120')).toBeInTheDocument()
    await pick('False')
    await click('The next day comes', 'The next day comes', 'Repair 2 Dec and clear it')
    expect(screen.getByText(/balance 150, not 120/)).toBeInTheDocument()
    await click('The next day comes')
    expect(screen.getByText(/reads the wrong balance of the day before/)).toBeInTheDocument()
  })
})
