import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import { run, stateOf } from './kit/sim'
import { code, MACHINE, measure, stages, TUNE, type Settings } from './models/spark-tuning-knobs'
import { perTaskMb, sent } from './models/tuning-views'
import SparkTuningKnobs from './spark-tuning-knobs'
import { DriverPull, ReadTheStage, TaskSize, UnderThreshold } from './tuning-views'

const base: Settings = { threshold: '10MB', partitions: 200, aqe: true }

describe('spark-tuning-knobs model', () => {
  test('broadcast removes the join shuffle; AQE merges and splits', () => {
    expect(measure(base, false)).toMatchObject({ shuffledGb: 44, verdict: 'fine' })
    expect(measure({ ...base, threshold: '100MB' }, false).shuffledGb).toBe(4)
    expect(measure({ ...base, partitions: 8 }, false).verdict).toBe('spills to disk')
    expect(measure({ ...base, partitions: 8000, aqe: false }, false).verdict).toBe(
      'many tiny tasks',
    )
    expect(measure({ ...base, partitions: 8000 }, false).verdict).toBe('fine')
    // Split toward the average ordinary partition (164 MB), which is above the 64 MB target.
    expect(stages(base, true)[0]?.split).toBe(51)
    expect(measure({ ...base, aqe: false }, true).verdict).toBe('spills to disk')
    expect(measure(base, true).verdict).toBe('fine')
    // With 8 partitions the hot one is under 5 times the median, so it is not split.
    expect(stages({ ...base, partitions: 8 }, true)[0]?.split).toBe(0)
  })

  test('a run is only offered after a change, and names what changed', () => {
    const s = stateOf(
      TUNE,
      run(TUNE, [
        { type: 'run' },
        { type: 'set', settings: { partitions: 8, aqe: false } },
        { type: 'run' },
      ]),
    )
    expect(s.runs[1]?.changed).toEqual(['partitions', 'AQE'])
    expect(TUNE.step(s, { type: 'run' })).toBeNull()
    expect(code(base).join('')).toContain('spark.databricks.optimizer')
    for (const line of code(base)) expect(line.length).toBeLessThanOrEqual(34)
  })

  test('Forward asks once and ends', () => {
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(s.runs).toHaveLength(1)
  })

  test('small views compute', () => {
    expect(perTaskMb(100)).toBe(307)
    expect(sent('10MB', 30)).toBe(false)
    expect(sent('50MB', 30)).toBe(true)
  })
})

describe('spark-tuning-knobs visual', () => {
  test('measure, change one setting, measure again', async () => {
    const user = userEvent.setup()
    const { container } = render(<SparkTuningKnobs />)
    await user.click(radio('44 GB'))
    await user.click(button('Lock in'))
    await user.click(button('Run the job'))
    expect(readout('join of the last run')).toBe('sort-merge join')
    await user.click(radio('100 MB'))
    await user.click(button('Run the job'))
    expect(readout('join of the last run')).toBe('broadcast hash join')
    expect(screen.getByRole('cell', { name: 'threshold' })).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })

  test('small views', async () => {
    for (const View of [ReadTheStage, TaskSize, DriverPull, UnderThreshold]) {
      const view = render(<View />)
      expect(await seriousViolations(view.container)).toEqual([])
      view.unmount()
    }
  })
})
