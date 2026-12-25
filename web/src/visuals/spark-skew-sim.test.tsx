import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { send, stateOf, type History } from './kit/sim'
import {
  code,
  CUSTOMERS_MB,
  customersReadMb,
  EVEN,
  hotPartitions,
  ORDERS_MB,
  prediction,
  PARTITIONS,
  salted,
  sizes,
  skewMachine,
  tasksOf,
  timing,
  type SkewConfig,
  type SkewEvent,
  type SkewState,
} from './models/spark-skew-sim'
import SparkSkewSim, {
  SparkHotKey,
  SparkPartitionsTasks,
  SparkSalting,
  SparkSkewFixes,
  SparkSkewTaskBars,
  SparkStageShuffle,
  SparkTaskSummary,
} from './spark-skew-sim'

const ALL: SkewConfig[] = [1, 5, 40, 90].flatMap((share) =>
  (['none', 'aqe', 'salt'] as const).map((fix) => ({ share, fix })),
)
const SKIP: SkewEvent = { type: 'predict', value: null }
const FAIL: SkewEvent = { type: 'fail' }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('spark-skew-sim model', () => {
  test('no fix changes how many bytes of orders are read', () => {
    for (const c of ALL) {
      expect(sum(sizes(c))).toBeCloseTo(ORDERS_MB, 3)
      expect(sum(tasksOf(c).map((t) => t.mb))).toBeCloseTo(ORDERS_MB, 3)
      expect(timing(tasksOf(c)).stage).toBeGreaterThanOrEqual(EVEN)
      expect(prediction(c).options).toContain(prediction(c).answer)
      for (const line of code(c)) expect(line.length).toBeLessThanOrEqual(34)
    }
  })

  test('AQE splits only a skewed partition, and only the hot one', () => {
    expect(tasksOf({ share: 1, fix: 'aqe' })).toHaveLength(PARTITIONS)
    const tasks = tasksOf({ share: 40, fix: 'aqe' })
    expect(tasks.filter((t) => t.part > 0).every((t) => t.partition === 107)).toBe(true)
    expect(tasks.filter((t) => t.part === 0)).toHaveLength(PARTITIONS - 1)
    expect(timing(tasks).stragglers).toEqual([])
  })

  test('a salt spreads the key and costs 8 copies of customers', () => {
    const salt: SkewConfig = { share: 40, fix: 'salt' }
    expect(hotPartitions(salt)).toHaveLength(8)
    expect(customersReadMb(salt)).toBe(8 * CUSTOMERS_MB)
    expect(customersReadMb({ share: 40, fix: 'none' })).toBe(CUSTOMERS_MB)
    const stage = (fix: SkewConfig['fix']) => timing(tasksOf({ share: 40, fix })).stage
    expect(stage('aqe')).toBeLessThan(stage('salt'))
    expect(stage('salt')).toBeLessThan(stage('none') / 5)
  })

  test('a task may fail 3 times; the 4th failure ends the job', () => {
    const m = skewMachine({ share: 40, fix: 'none' })
    let h: History<SkewState, SkewEvent> = []
    while (stateOf(m, h).phase !== 'waiting') h = send(m, h, m.next(stateOf(m, h)) ?? SKIP)
    for (let i = 0; i < 3; i++) h = send(m, h, FAIL)
    expect(stateOf(m, h)).toMatchObject({ phase: 'waiting', attempts: 4 })
    h = send(m, h, FAIL)
    expect(stateOf(m, h).phase).toBe('failed')
    expect(m.next(stateOf(m, h))).toBeNull()
  })

  test('salted rows with the same salt stay together', () => {
    expect(new Set(salted(1).map((r) => r.partition)).size).toBe(1)
    for (const r of salted(4))
      expect(salted(4).filter((x) => x.salt === r.salt && x.partition !== r.partition)).toEqual([])
  })
})

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const slide = (value: number) =>
  fireEvent.change(screen.getByRole('slider'), { target: { value: String(value) } })
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('spark-skew-sim visual', () => {
  test('without a fix one task holds the stage; a failure makes it longer', async () => {
    const { container } = render(<SparkSkewSim />)
    press('Forward', 'Forward')
    pick('The biggest task')
    press('Lock in', 'Forward')
    expect(screen.getByText('49 of 50 cores idle')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
    press('A big task runs out of memory', 'Forward')
    expect(readout('stage time')).toMatch(/^2\d min/)
  })

  test('AQE splits p107 into many tasks', () => {
    render(<SparkSkewSim />)
    pick('AQE skew join')
    press('Forward', 'Forward')
    expect(screen.getByText('p107 part 1')).toBeInTheDocument()
    press('Skip', 'Forward')
    expect(readout('stage time')).toBe('45 s')
  })

  test('the salt spreads the key over 8 partitions', () => {
    render(<SparkSkewSim />)
    pick('Salt, N = 8')
    press('Forward')
    expect(place('Shuffle partitions of orders').getAllByText(/^p\d+$/)).toHaveLength(8)
    expect(place('Rows to join').getByText('copied')).toBeInTheDocument()
  })
})

describe('small views', () => {
  test('spark-partitions-tasks', async () => {
    const { container } = render(<SparkPartitionsTasks />)
    expect(screen.queryByText('idle')).toBeNull()
    slide(9)
    expect(screen.getAllByText('idle')).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-stage-shuffle', async () => {
    const { container } = render(<SparkStageShuffle />)
    press('Start the tasks', 'Finish the tasks', 'Start stage 2', 'Start the tasks')
    expect(screen.getAllByText('runs')).toHaveLength(3)
    press('Finish the tasks')
    expect(place('Output').getAllByText(/reduce/)).toHaveLength(3)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-skew-task-bars', async () => {
    const { container } = render(<SparkSkewTaskBars />)
    expect(screen.getAllByText('done, core idle')).toHaveLength(3)
    slide(9)
    expect(screen.getByText('stage done')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-hot-key', async () => {
    const { container } = render(<SparkHotKey />)
    for (const n of ['2', '4', '8']) {
      pick(n)
      expect(screen.getAllByText('c12')).toHaveLength(6)
    }
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-task-summary', async () => {
    const { container } = render(<SparkTaskSummary />)
    expect(screen.getByText(/^Skew\./)).toBeInTheDocument()
    pick('Stage 9')
    expect(screen.getByText(/^Not skew/)).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-skew-fixes', async () => {
    const { container } = render(<SparkSkewFixes />)
    pick('collect_list per key')
    expect(
      screen.getByText('try first').closest('[data-token]') ?? document.body,
    ).toHaveTextContent('Salt')
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-salting', async () => {
    const { container } = render(<SparkSalting />)
    slide(3)
    expect(screen.getAllByText('customer')).toHaveLength(8)
    expect(await seriousViolations(container)).toEqual([])
  })
})
