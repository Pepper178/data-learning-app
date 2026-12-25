import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'

import { componentBundle } from '../content/bundle'
import { contentCatalog } from '../content/catalog'
import { ProgressContext } from '../progress/context'
import type { AnswerEvent } from '../progress/progress'
import { createLocalProgress, ProgressStore, STORAGE_KEY } from '../progress/store'
import { routes } from '../routes'

const LESSON = 'de6-spark/05-data-skew'
const QUICK = `${LESSON}#s0`

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

async function renderAt(path: string, progress = new ProgressStore(contentCatalog, undefined)) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  await act(async () => {
    render(
      <ProgressContext value={progress}>
        <RouterProvider router={router} />
      </ProgressContext>,
    )
  })
  return { router, progress }
}

function event(questionId: string, correct: boolean, daysAgo: number): AnswerEvent {
  return {
    questionId,
    componentId: 'de6-spark',
    lessonId: LESSON,
    source: 'lesson',
    answer: [0],
    correct,
    at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  }
}

test('a wrong answer from two days ago is due: badge, review, then nothing due', async () => {
  const user = userEvent.setup()
  const progress = new ProgressStore(contentCatalog, undefined)
  progress.recordAnswer(event(QUICK, false, 2))
  await renderAt('/review', progress)

  expect(screen.getByRole('link', { name: /^Review,\s*1\s*due$/ })).toBeInTheDocument()
  expect(screen.getByText(/1 question is due/)).toBeInTheDocument()
  // Awaited act() lets React 19 finish rendering the question that suspends on content.
  await act(async () => user.click(screen.getByRole('button', { name: 'Start review' })))

  // The lesson content loads first; on a busy machine that takes more than the default second.
  const question = await screen.findByRole('group', {}, { timeout: 10_000 })
  expect(screen.getByRole('button', { name: 'Finish review' })).toBeDisabled()
  // Pick the right option, read from the content.
  const bundle = await componentBundle('de6-spark')
  const step = bundle?.lessons[0]?.steps[0]
  const correctIndex = step?.part === 'learn' ? step.check.options.findIndex((o) => o.correct) : -1
  // Options are shuffled; each input's value is its index in the content.
  await user.click(question.querySelector(`input[value="${correctIndex}"]`) as HTMLElement)
  await user.click(screen.getByRole('button', { name: 'Check' }))
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Finish review' }))

  expect(screen.getByText('Review done: 1 question answered.')).toHaveAttribute('role', 'status')
  expect(screen.getByText(/Nothing is due/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Review,\s*0\s*due$/ })).toBeInTheDocument()
  expect(progress.getState().review[QUICK]?.box).toBe(1)
  expect(progress.getState().xp).toBe(5)
})

test('the component page shows lesson mastery', async () => {
  const progress = new ProgressStore(contentCatalog, undefined)
  progress.recordAnswer(event(QUICK, true, 0))
  await renderAt('/c/de6-spark', progress)
  expect(screen.getByRole('link', { name: /Data skew, attempted/ })).toBeInTheDocument()
})

test('with localStorage disabled the app works and says so in one line', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  await renderAt(`/l/${LESSON}`, createLocalProgress(contentCatalog))
  expect(screen.getByRole('status')).toHaveTextContent(/not letting us save progress/)
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Data skew')
})

test('a corrupted stored value resets cleanly and says so', async () => {
  localStorage.setItem(STORAGE_KEY, '{"version":1,"questions":')
  await renderAt('/de', createLocalProgress(contentCatalog))
  expect(screen.getByRole('status')).toHaveTextContent(/could not be read, so it was reset/)
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Data Engineering')
})

test('account: export, then import the file in another browser', async () => {
  const user = userEvent.setup()
  let exported = ''
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    void (blob as Blob).text().then((t) => (exported = t))
    return 'blob:progress'
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

  const source = new ProgressStore(contentCatalog, undefined)
  source.recordAnswer(event(QUICK, true, 0))
  await renderAt('/account', source)
  await user.click(screen.getByRole('button', { name: 'Export progress' }))
  await vi.waitFor(() => expect(exported).toContain('data-learning-app/progress'))
  document.body.innerHTML = ''

  const { progress: target } = await renderAt('/account')
  const file = new File([exported], 'progress.json', { type: 'application/json' })
  await user.upload(screen.getByLabelText('Progress file to import'), file)
  expect(await screen.findByText(/Progress imported/)).toBeInTheDocument()
  expect(target.getState().questions[QUICK]?.correct).toBe(true)

  await user.upload(
    screen.getByLabelText('Progress file to import'),
    new File(['{"nope":1}'], 'x.json', { type: 'application/json' }),
  )
  expect(await screen.findByText(/not a progress export/)).toBeInTheDocument()
})

test('the syllabus page continues the last lesson left unfinished', async () => {
  const progress = new ProgressStore(contentCatalog, undefined)
  progress.recordPosition(LESSON, 3, 11)
  await renderAt('/de', progress)
  expect(screen.getByText('Continue where you left off')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Continue/ })).toHaveAttribute(
    'href',
    `/l/${LESSON}?step=4`,
  )
})
