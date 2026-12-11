import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { seriousViolations } from '../test/axe'
import { routes } from '../routes'
import { AuthContext, type Auth } from './context'

function auth(overrides: Partial<Auth> = {}): Auth {
  return {
    status: 'signed-in',
    account: { sub: 's1', name: 'Ada Learner', email: 'ada@example.test' },
    importOffer: false,
    deleted: false,
    signIn: vi.fn(),
    signOut: vi.fn(() => Promise.resolve()),
    deleteAccount: vi.fn(() => Promise.resolve('deleted' as const)),
    keepLocalProgress: vi.fn(() => Promise.resolve(true)),
    declineLocalProgress: vi.fn(),
    ...overrides,
  }
}

async function renderAt(path: string, value: Auth) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  let container!: HTMLElement
  await act(async () => {
    container = render(
      <AuthContext value={value}>
        <RouterProvider router={router} />
      </AuthContext>,
    ).container
  })
  return container
}

test('signed in: the app bar links to the account, which names the learner', async () => {
  const value = auth()
  await renderAt('/account', value)
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  const bar = screen.getByRole('banner')
  expect(within(bar).getByRole('link', { name: 'Account' })).toBeInTheDocument()
  expect(screen.getByText(/Signed in as/)).toHaveTextContent('Ada Learner (ada@example.test)')
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(value.signOut).toHaveBeenCalledOnce()
})

test('a hostile display name or email renders as plain text', async () => {
  // Names come from GitHub through Keycloak (which also rejects < and > in names).
  const name = '<img src=x onerror="window.__xss=1">'
  const email = '"><script>window.__xss=2</script>@example.test'
  const container = await renderAt('/account', auth({ account: { sub: 's1', name, email } }))
  expect(screen.getByText(/Signed in as/)).toHaveTextContent(`${name} (${email})`)
  expect(container.querySelector('img[src="x"], script')).toBeNull()
  expect((window as { __xss?: number }).__xss).toBeUndefined()
})

test('deleting the account needs the word typed in the dialog', async () => {
  const value = auth()
  const container = await renderAt('/account', value)
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account…' }))
  const dialog = screen.getByRole('dialog', { name: 'Delete your account?' })
  expect(await seriousViolations(container)).toEqual([])
  const confirm = within(dialog).getByRole('button', { name: 'Delete my account' })
  expect(confirm).toBeDisabled()
  await userEvent.type(within(dialog).getByLabelText(/to confirm/), 'delet')
  expect(confirm).toBeDisabled()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(value.deleteAccount).not.toHaveBeenCalled()

  // Opening again starts with an empty field.
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account…' }))
  const field = within(dialog).getByLabelText(/to confirm/)
  expect(field).toHaveValue('')
  await userEvent.type(field, 'Delete')
  await userEvent.click(confirm)
  expect(value.deleteAccount).toHaveBeenCalledOnce()
})

test.each([
  ['failed' as const, 'Nothing was removed; try again'],
  ['cancelled' as const, 'GitHub was closed before it confirmed it is you'],
])('a %s deletion says nothing was removed', async (result, text) => {
  const value = auth({ deleteAccount: vi.fn(() => Promise.resolve(result)) })
  await renderAt('/account', value)
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account…' }))
  const dialog = screen.getByRole('dialog', { name: 'Delete your account?' })
  await userEvent.type(within(dialog).getByLabelText(/to confirm/), 'delete{Enter}')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(text)
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Nothing was removed')
})

test('the first sign-in offers to keep this browser’s progress, once per choice', async () => {
  const value = auth({ importOffer: true })
  const container = await renderAt('/', value)
  const offer = screen.getByRole('region', { name: 'Keep the progress from this browser?' })
  expect(offer).toBeInTheDocument()
  expect(await seriousViolations(container)).toEqual([])
  await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
  expect(value.keepLocalProgress).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
  expect(value.declineLocalProgress).toHaveBeenCalledOnce()
})

test('anonymous account page explains sign-in is optional', async () => {
  const value = auth({ status: 'anonymous', account: undefined })
  await renderAt('/account', value)
  expect(screen.getByText(/Signing in is optional/)).toBeInTheDocument()
  await userEvent.click(screen.getAllByRole('button', { name: 'Sign in' })[1] as HTMLElement)
  expect(value.signIn).toHaveBeenCalledOnce()
})

test('after deletion a notice confirms it on whatever page opens', async () => {
  await renderAt('/', auth({ status: 'anonymous', account: undefined, deleted: true }))
  const notices = screen.getAllByRole('status').map((n) => n.textContent)
  expect(notices.some((t) => t?.startsWith('Your account was deleted.'))).toBe(true)
})

test('a sign-in that cannot start says why', async () => {
  await renderAt(
    '/',
    auth({
      status: 'anonymous',
      account: undefined,
      signInError: 'Sign-in needs a secure connection.',
    }),
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Sign-in needs a secure connection.')
})

test('while the server is unreachable, a notice says progress will sync later', async () => {
  let status: 'offline' | 'saved' = 'offline'
  const listeners = new Set<() => void>()
  const remote = {
    subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
    getSyncStatus: () => status,
  } as unknown as Auth['remote']
  await renderAt('/de', auth({ remote }))
  expect(screen.getAllByRole('status').map((s) => s.textContent)).toContainEqual(
    expect.stringContaining('will sync when the connection is back'),
  )
  status = 'saved'
  act(() => listeners.forEach((l) => l()))
  expect(screen.queryByText(/will sync when the connection is back/)).toBeNull()
})
