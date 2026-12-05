import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from './routes'

// Awaited act() lets React 19 finish rendering components that suspend on lazy content.
async function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  await act(async () => {
    render(<RouterProvider router={router} />)
  })
  return router
}

const heading = () => screen.getByRole('heading', { level: 1 })

test.each([
  ['/', 'Learn how data systems work inside'],
  ['/de', 'Data Engineering'],
  ['/ops', 'DataOps'],
  ['/c/de1-postgres', 'DE1 SQL and PostgreSQL internals'],
  ['/c/op2-git/exam', 'Exam'],
  ['/c/op2-git/lab', 'Self-lab'],
  ['/c/op2-git/cheatsheet', 'Cheat sheet'],
  ['/l/de6-spark/05-data-skew', 'Data skew'],
  ['/l/de6-spark/04-lesson', 'Lesson 4'],
  ['/review', 'Review'],
  ['/account', 'Account'],
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/sources', 'Sources'],
])('%s renders "%s"', async (path, title) => {
  await renderAt(path)
  expect(await screen.findByRole('heading', { level: 1 }, { timeout: 5000 })).toHaveTextContent(
    title,
  )
})

test.each([
  '/does-not-exist',
  '/c/de99-nope',
  '/c/nope/exam',
  '/l/de1-postgres/99-x',
  '/l/de6-spark/05-lesson',
  '/l/',
])('%s renders the 404 page', async (path) => {
  await renderAt(path)
  expect(heading()).toHaveTextContent('Page not found')
})

test('syllabus page lists components in order and offers a Continue card', async () => {
  await renderAt('/ops')
  const nodes = screen.getAllByRole('listitem')
  expect(nodes).toHaveLength(8)
  expect(nodes[0]).toHaveTextContent('OP1')
  expect(nodes[7]).toHaveTextContent('OP8')
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/c/op1-linux')
})

test('the active syllabus tab is marked as the current page', async () => {
  await renderAt('/de')
  const tabs = screen.getByRole('navigation', { name: 'Syllabi' })
  expect(tabs.querySelector('[aria-current="page"]')).toHaveTextContent('Data Engineering')
})

test('the sign-in button is inert until auth exists', async () => {
  await renderAt('/')
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
})

test('the theme toggle applies and remembers dark mode', async () => {
  localStorage.clear()
  await renderAt('/')
  const toggle = screen.getByRole('button', { name: 'Dark mode' })
  expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem('theme')).toBe('dark')
})
