import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { SignInDialog } from './SignInDialog'

test('the sign-in dialog offers GitHub and can be dismissed', async () => {
  const onContinue = vi.fn()
  const onClose = vi.fn()
  render(<SignInDialog open busy={false} onContinue={onContinue} onClose={onClose} />)
  await userEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }))
  expect(onContinue).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(onClose).toHaveBeenCalled()
})

test('while GitHub is open the button waits and errors are announced', () => {
  render(
    <SignInDialog
      open
      busy
      error="Sign-in did not finish."
      onContinue={vi.fn()}
      onClose={vi.fn()}
    />,
  )
  expect(screen.getByRole('button', { name: 'Waiting for GitHub…' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('Sign-in did not finish.')
})
