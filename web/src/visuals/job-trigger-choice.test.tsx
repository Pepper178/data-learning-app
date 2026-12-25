import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'

import { seriousViolations } from '../test/axe'
import { button, radio, readout } from './dbx-test-kit'
import { ArrivalSpread, NoDataGuard, ScheduleGuess } from './job-trigger-choice'
import { scheduleAt } from './models/job-trigger-choice'

test('the small views for choosing a trigger', async () => {
  expect(scheduleAt(14).missed).toBe(0)
  expect(scheduleAt(5).missed).toBe(3)
  const user = userEvent.setup()
  const { container } = render(
    <>
      <ArrivalSpread />
      <ScheduleGuess />
      <NoDataGuard />
    </>,
  )
  await user.click(radio('partner drop'))
  expect(screen.getByText(/Any set time is a guess/)).toBeInTheDocument()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '15' } })
  expect(readout('days run without the data')).toBe('0 of 7')
  await user.click(button('Check for a run by 10:00'))
  expect(screen.getByText('no run by 10:00')).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
})
