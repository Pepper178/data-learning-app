import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { seriousViolations } from '../test/axe'
import { lab } from '../test/fixtures'
import { LabSteps } from './LabSteps'

test('numbered steps with command, expected output and a tick box', async () => {
  render(<LabSteps lab={lab} />)
  expect(screen.getByRole('heading', { name: /Step 1 Start a Spark shell/ })).toBeInTheDocument()
  expect(screen.getByText(lab.steps[0]?.command ?? '')).toBeInTheDocument()
  expect(screen.getByText(lab.steps[0]?.expected ?? '')).toBeInTheDocument()
  const tick = screen.getByRole('checkbox', { name: 'Done with step 2' })
  await userEvent.click(tick)
  expect(tick).toBeChecked()
  expect(screen.getByText(/1 of 2 done/)).toBeInTheDocument()
})

test('Copy writes the command to the clipboard', async () => {
  const user = userEvent.setup()
  render(<LabSteps lab={lab} />)
  await user.click(screen.getByRole('button', { name: 'Copy step 1 command' }))
  expect(await navigator.clipboard.readText()).toBe(lab.steps[0]?.command)
  expect(screen.getAllByRole('status')[0]).toHaveTextContent('Copied.')
})

test('Copy falls back to a message when the clipboard is unavailable', async () => {
  const original = navigator.clipboard
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  try {
    render(<LabSteps lab={lab} />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy step 2 command' }))
    expect(screen.getAllByRole('status')[1]).toHaveTextContent(
      'Could not copy. Select the command and copy it by hand.',
    )
  } finally {
    Object.defineProperty(navigator, 'clipboard', { value: original, configurable: true })
  }
})

test('no serious axe violations', async () => {
  const { container } = render(<LabSteps lab={lab} />)
  expect(await seriousViolations(container)).toEqual([])
})
