import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from './routes'
import { seriousViolations } from './test/axe'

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
  ['/c/de1-postgres', 'SQL and PostgreSQL internals'],
  ['/c/op2-git/exam', 'Exam'],
  ['/c/op2-git/lab', 'Self-lab'],
  ['/c/op2-git/cheatsheet', 'Cheat sheet'],
  ['/l/de6-spark/05-data-skew', 'Data skew'],
  ['/l/de7-trino/04-lesson', 'Lesson 4'],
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

test('syllabus page lists components in order and offers a Start card', async () => {
  await renderAt('/ops')
  const nodes = screen.getAllByRole('listitem')
  expect(nodes).toHaveLength(8)
  expect(nodes[0]).toHaveTextContent('Linux')
  expect(nodes[7]).toHaveTextContent('DataOps practice and data quality')
  // Component codes (OP1, DE6…) are internal ids, never shown.
  expect(document.body.textContent).not.toMatch(/\b(DE|OP)\d+\b/)
  expect(screen.getByRole('link', { name: /^Start/ })).toHaveAttribute('href', '/c/op1-linux')
})

test('the active syllabus tab is marked as the current page', async () => {
  await renderAt('/de')
  const tabs = screen.getByRole('navigation', { name: 'Syllabi' })
  expect(tabs.querySelector('[aria-current="page"]')).toHaveTextContent('Data Engineering')
})

test('the app bar offers sign-in to anonymous learners', async () => {
  await renderAt('/')
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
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

test('sources are grouped by syllabus', async () => {
  await renderAt('/sources')
  const [de, ops] = screen.getAllByRole('table')
  expect(screen.getByRole('region', { name: 'Data Engineering' })).toContainElement(de ?? null)
  expect(screen.getByRole('region', { name: 'DataOps' })).toContainElement(ops ?? null)
  const tables = [de, ops]
  expect(tables[0]).toHaveTextContent('Spark')
  expect(tables[0]).not.toHaveTextContent('Linux')
  expect(tables[1]).toHaveTextContent('Linux')
  expect(tables[1]).not.toHaveTextContent('Spark')
})

test('sources list all 28 components, each linking to an https page, and no private reference', async () => {
  await renderAt('/sources')
  const rows = screen.getAllByRole('row').filter((r) => r.querySelector('td'))
  // Kubernetes has two sources: a book and the documentation.
  expect(rows).toHaveLength(29)
  expect(new Set(rows.map((r) => r.querySelector('td')?.textContent)).size).toBe(28)
  for (const row of rows) {
    expect(row.querySelector('a')?.getAttribute('href')).toMatch(/^https:\/\//)
  }
  expect(document.body.textContent).not.toMatch(/REF-|ddia/i)
})

test('every footer link opens a real page', async () => {
  const router = await renderAt('/')
  const footer = screen.getByRole('contentinfo')
  const internal = [...footer.querySelectorAll('a')]
    .map((a) => a.getAttribute('href') ?? '')
    .filter((href) => href.startsWith('/'))
  expect(internal).toEqual(['/sources', '/privacy', '/terms', '/account'])
  for (const href of internal) {
    await act(async () => {
      await router.navigate(href)
    })
    expect(heading()).not.toHaveTextContent(/not found/i)
  }
  const external = [...footer.querySelectorAll('a[target="_blank"]')]
  expect(external.map((a) => a.getAttribute('href'))).toEqual([
    'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    'https://github.com/Pepper178/data-learning-app/blob/main/LICENSE',
  ])
  for (const a of external) expect(a.getAttribute('rel')).toContain('noopener')
})

test.each(['/privacy', '/terms'])('%s has no serious accessibility violations', async (path) => {
  await renderAt(path)
  expect(await seriousViolations(document.body)).toEqual([])
})
