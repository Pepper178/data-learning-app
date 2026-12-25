import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import {
  code,
  config,
  INPUT,
  GROUPED_ROWS,
  prediction,
  replan,
  reshapeMachine,
  scanPartitions,
} from './models/spark-partition-sizing'
import SparkPartitionSizing, {
  SparkAqeReplan,
  SparkCoalesce,
  SparkFilterFirst,
  SparkHashPartitions,
  SparkInputSplits,
} from './spark-partition-sizing'

const button = (name: string) => screen.getByRole('button', { name })
const press = (...names: string[]) => names.forEach((n) => fireEvent.click(button(n)))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const place = (name: string) => within(screen.getByRole('region', { name }))
const readout = (label: string) => screen.getByText(label).previousElementSibling?.textContent

describe('spark-partition-sizing model', () => {
  test('files become partitions as in FilePartition.scala', () => {
    expect(scanPartitions(INPUT.parquet).map((p) => p.mb)).toEqual([128, 128, 128, 128, 88])
    expect(scanPartitions(INPUT.gzip)).toEqual([{ files: 1, mb: 600 }])
    const small = scanPartitions(INPUT.small)
    expect(small.map((p) => p.files)).toEqual([26, 26, 26, 26, 26, 20])
  })

  test('repartition and coalesce keep every row', () => {
    for (const op of ['repartition(2)', 'coalesce(2)', 'repartition(6)'] as const) {
      const s = reshapeMachine.step(reshapeMachine.initial, op)?.state
      expect(new Set(s?.partitions.flat()).size).toBe(GROUPED_ROWS)
      expect(s?.tasks).toBe(op === 'coalesce(2)' ? 2 : 4)
    }
  })

  test('AQE merges small, splits skewed and leaves evenly big partitions', () => {
    expect(replan('small').length).toBeLessThan(8)
    expect(replan('even')).toHaveLength(8)
    expect(replan('skew').filter((t) => t.from === 2)).toHaveLength(4)
  })

  test('the right prediction is always one of the options, and the code fits', () => {
    for (const data of ['daily', 'backfill'] as const)
      for (const aqe of [true, false]) {
        const c = config(data, 16, aqe)
        expect(prediction(c).options).toContain(prediction(c).answer)
        for (const line of code(c)) expect(line.length).toBeLessThanOrEqual(34)
      }
  })
})

describe('spark-partition-sizing visual', () => {
  test('daily: predict, AQE merges to 6 tasks, two waves, nothing spills', async () => {
    const { container } = render(<SparkPartitionSizing />)
    press('Forward', 'Forward')
    expect(place('Local disk 1').getAllByText(/^file of/)).toHaveLength(2)
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    pick('One per shuffle partition')
    press('Lock in', 'Forward')
    expect(screen.getByRole('status')).toHaveTextContent('You said: One per shuffle partition.')
    expect(readout('reduce tasks')).toBe('6')
    press('Forward', 'Forward', 'Forward', 'Forward')
    expect(button('Forward')).toHaveAttribute('aria-disabled', 'true')
    expect(place('Output').getAllByText(/^reduce/)).toHaveLength(6)
    expect(readout('tasks that spill')).toBe('0')
    expect(await seriousViolations(container)).toEqual([])
  })

  test('backfill with 2 partitions: AQE cannot help and both tasks spill', () => {
    render(<SparkPartitionSizing />)
    pick('Backfill, 16 GB')
    pick('2')
    press('Forward', 'Forward', 'Skip', 'Forward', 'Forward')
    expect(readout('in the biggest task')).toBe('8 GB')
    expect(readout('tasks that spill')).toBe('2')
    press('Lose executor 2')
    expect(place('Local disk 2').getByText('gone with the executor')).toBeInTheDocument()
    expect(screen.getAllByText(/map 1 and map 3 were there/)[0]).toBeInTheDocument()
  })
})

describe('small views', () => {
  test('spark-input-splits', async () => {
    const { container } = render(<SparkInputSplits />)
    pick('1 gzip file')
    expect(place('Scan partitions, one task each').getAllByText(/^task/)).toHaveLength(1)
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-hash-partitions: more partitions, less per task', async () => {
    const { container } = render(<SparkHashPartitions />)
    expect(place('p0').getByText('4 GB, spills')).toBeInTheDocument()
    pick('8')
    expect(place('p7').getByText('1 GB')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-coalesce: one call at a time', async () => {
    const { container } = render(<SparkCoalesce />)
    press('coalesce(2)')
    expect(place('Aggregation stage').getByText('2 tasks')).toBeInTheDocument()
    expect(button('repartition(2)')).toHaveAttribute('aria-disabled', 'true')
    press('Reset', 'repartition(2)')
    expect(place('Aggregation stage').getByText('4 tasks')).toBeInTheDocument()
    press('Reset', 'repartition(6)')
    expect(place('Partition 5').getByText('r6')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-aqe-replan', async () => {
    const { container } = render(<SparkAqeReplan />)
    pick('Other side is tiny')
    expect(screen.getByText('BroadcastHashJoin')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
  test('spark-filter-first', async () => {
    const { container } = render(<SparkFilterFirst />)
    expect(place('Shuffle').getByText('12 rows cross the network')).toBeInTheDocument()
    pick('Before the join')
    expect(place('Shuffle').getByText('7 rows cross the network')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
