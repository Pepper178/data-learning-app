import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Timer } from './Timer'

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

test('the timer is off until the learner starts it, counts down, and never submits', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  render(<Timer attemptId="a1" minutes={90} />)
  await user.click(screen.getByRole('button', { name: 'Start a 90-minute timer' }))
  expect(screen.getByText(/90:00 left/)).toBeInTheDocument()
  act(() => vi.advanceTimersByTime(61_000))
  expect(screen.getByText(/88:59 left/)).toBeInTheDocument()
  act(() => vi.advanceTimersByTime(89 * 60_000))
  expect(screen.getByText('Time is up')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Stop timer' }))
  expect(screen.getByRole('button', { name: 'Start a 90-minute timer' })).toBeInTheDocument()
})

test('the start time survives a reload of the same attempt', () => {
  localStorage.setItem('final-timer:a2', String(Date.now() - 30 * 60_000))
  render(<Timer attemptId="a2" minutes={90} />)
  expect(screen.getByText(/60:00 left|59:5\d left/)).toBeInTheDocument()
})
