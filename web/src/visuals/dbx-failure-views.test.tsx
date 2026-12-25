import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, radio } from './dbx-test-kit'
import { ExecutorOomTasks, LibraryPrecedence, TerminationReason } from './dbx-failure-triage'
import { importedVersion, partitionFate, REASONS } from './models/dbx-failure-views'

test('the small views of the failures lesson', async () => {
  expect(importedVersion(true, true).from).toBe('notebook')
  expect([1, 4, 5, 7].map(partitionFate)).toEqual(['fits', 'fits', 'spills', 'out of memory'])
  for (const r of Object.values(REASONS)) expect(r.code.length).toBeLessThanOrEqual(32)
  const user = userEvent.setup()
  const { container } = render(
    <>
      <TerminationReason />
      <LibraryPrecedence />
      <ExecutorOomTasks />
    </>,
  )
  await user.click(radio('second'))
  expect(screen.getByText(/none of that machine left/)).toBeInTheDocument()
  await user.click(button('%pip install here'))
  expect(screen.getByText(/import requests gets 2.33.0/)).toBeInTheDocument()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '8' } })
  expect(screen.getByText('out of memory')).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
})
