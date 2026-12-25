import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { reachable } from '../test/reachable'
import { button, playThrough, radio, readout } from './dbx-test-kit'
import LakeflowJobDag, { JobDependsOn, JobTaskTypes, SqlTaskRun } from './lakeflow-job-dag'
import { WORK } from './models/job-dag-views'
import {
  code,
  depsOf,
  MACHINE,
  status,
  TASKS,
  total,
  type DagEvent,
} from './models/lakeflow-job-dag'

const EVENTS: DagEvent[] = [
  { type: 'advance' },
  { type: 'fail' },
  ...(['side', 'chain'] as const).flatMap((shape) =>
    (['serverless', 'shared', 'each'] as const).map((compute) => ({
      type: 'set' as const,
      shape,
      compute,
    })),
  ),
]

describe('lakeflow-job-dag model', () => {
  test('no task starts before all its upstream tasks succeeded', () => {
    for (const { s } of reachable(MACHINE, EVENTS))
      for (const t of TASKS)
        if (['starting', 'running', 'succeeded', 'failed'].includes(status(s, t.id)))
          for (const d of depsOf(s.shape)[t.id]) expect(status(s, d)).toBe('succeeded')
  })

  test('the graph and the compute decide the run time; Forward ends', () => {
    const base = { t: 0, failed: null }
    expect(total({ ...base, shape: 'side', compute: 'shared' })).toBe(26)
    expect(total({ ...base, shape: 'chain', compute: 'shared' })).toBe(30)
    expect(total({ ...base, shape: 'side', compute: 'each' })).toBe(31)
    expect(total({ ...base, shape: 'side', compute: 'serverless' })).toBe(23)
    const { asked, s } = playThrough(MACHINE)
    expect(asked).toBe(1)
    expect(status(s, 'refresh_dash')).toBe('succeeded')
    for (const line of [...code('side'), ...Object.values(WORK).flatMap((w) => w.yaml)])
      expect(line.length).toBeLessThanOrEqual(32)
  })
})

describe('lakeflow-job-dag visual and views', () => {
  test('a failure stops only what needs the failed task', async () => {
    const user = userEvent.setup()
    const { container } = render(<LakeflowJobDag />)
    await user.click(button('ingest fails'))
    expect(screen.getByText(/clean, checks|will not run/)).toBeInTheDocument()
    expect(readout('tasks active now')).toBe('0')
    expect(await seriousViolations(container)).toEqual([])
    await user.click(radio('one per task'))
    expect(readout('for the whole run')).toBe('31 min')
  })

  test('the small views', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <>
        <JobTaskTypes />
        <JobDependsOn />
        <SqlTaskRun />
      </>,
    )
    await user.click(radio('another job'))
    expect(screen.getByText(/Task type: Run Job/)).toBeInTheDocument()
    await user.click(radio('extract'))
    expect(screen.getByText(/so both start/)).toBeInTheDocument()
    await user.click(button('Run the next statement'))
    expect(screen.getByText('ran 1 of 3')).toBeInTheDocument()
    expect(await seriousViolations(container)).toEqual([])
  })
})
