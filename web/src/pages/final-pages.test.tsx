import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { contentCatalog } from '../content/catalog'
import { fixtureBundle } from '../final/fixtures.test-helpers'
import { ProgressContext } from '../progress/context'
import { ProgressStore } from '../progress/store'
import { routes } from '../routes'
import { seriousViolations } from '../test/axe'

const live = vi.hoisted(() => ({ value: true }))
const timeLimit = vi.hoisted(() => ({ minutes: 0 }))
vi.mock('../final/bundle', async () => {
  const { fixtureBundle: make } = await import('../final/fixtures.test-helpers')
  return {
    finalBundle: () => {
      const b = make(live.value)
      if (timeLimit.minutes && b.blueprint)
        b.blueprint = { ...b.blueprint, timeLimitMinutes: timeLimit.minutes }
      return Promise.resolve(b)
    },
    finalSummary: (syllabus: 'de' | 'ops') => ({
      syllabus,
      live: live.value,
      bankSize: make().questions.length,
    }),
  }
})

afterEach(() => {
  live.value = true
  timeLimit.minutes = 0
  vi.restoreAllMocks()
})

async function renderAt(path: string, progress = new ProgressStore(contentCatalog, undefined)) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  let container!: HTMLElement
  await act(async () => {
    ;({ container } = render(
      <ProgressContext value={progress}>
        <RouterProvider router={router} />
      </ProgressContext>,
    ))
  })
  return { router, progress, container }
}

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value')
  return value
}

const bundle = fixtureBundle()
const byPrompt = (text: string) =>
  bundle.questions.find((q) => text.includes(q.question.prompt.slice(0, 20)))

describe('final test', () => {
  test('coming soon until the blueprint exists', async () => {
    live.value = false
    await renderAt('/de/final')
    expect(
      await screen.findByRole('heading', { name: 'Data Engineering final test' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Coming soon/)).toBeInTheDocument()
    expect(screen.getByText(/of 150 questions written/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Start/ })).not.toBeInTheDocument()
  })

  test('the intro says there is no time limit and gives the pass mark', async () => {
    await renderAt('/de/final')
    const lead = await screen.findByText(/real-case questions drawn fresh/)
    expect(lead).toHaveTextContent('No time limit.')
    expect(lead).toHaveTextContent('Pass mark: 60%.')
  })

  test('a mock exam names its optional timer and its practice pass mark', async () => {
    timeLimit.minutes = 90
    await renderAt('/dbx/final')
    const lead = await screen.findByText(/real-case questions drawn fresh/)
    expect(lead).toHaveTextContent('An optional 90-minute timer')
    expect(lead).not.toHaveTextContent('No time limit')
    expect(lead).toHaveTextContent('Practice pass mark, set by this app')
  })

  test('the syllabus page links to the final test', async () => {
    await renderAt('/de')
    expect(screen.getByRole('link', { name: 'Open the final test' })).toHaveAttribute(
      'href',
      '/de/final',
    )
  })

  test('start, answer, flag, resume, submit, results, retake', async () => {
    const user = userEvent.setup()
    const { router, progress, container } = await renderAt('/de/final')
    expect(await screen.findByText(/Recommended: finish the lessons first/)).toBeInTheDocument()
    await act(async () => user.click(screen.getByRole('button', { name: 'Start the test' })))
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/de\/final\/[a-z0-9-]{8,}$/),
    )
    const attemptId = router.state.location.pathname.split('/').at(-1) ?? ''
    await screen.findByRole('heading', { name: /Question 1 of 5/ })
    expect(await seriousViolations(container)).toEqual([])

    // Answer question 1 with the right option, question 2 with a wrong one; flag 2.
    const pick = async (right: boolean) => {
      // <details> is a group too: take the question's fieldset.
      const group = must(screen.getAllByRole('group').find((g) => g.tagName === 'FIELDSET'))
      const q = must(byPrompt(group.textContent ?? ''))
      const n = q.id.match(/\d+$/)?.[0]
      await act(async () =>
        user.click(within(group).getByLabelText(`${right ? 'Alpha' : 'Beta'} choice ${n}`)),
      )
      return q
    }
    const first = await pick(true)
    // Nothing tells right from wrong before submitting.
    expect(screen.queryByText(/^Right\b|^Wrong\b|Why right|Why wrong|Correct\./)).toBeNull()
    expect(screen.queryByText(/\d+ of 5 \(/)).toBeNull()
    await act(async () => user.click(screen.getByRole('button', { name: 'Next' })))
    await pick(false)
    await act(async () => user.click(screen.getByRole('button', { name: 'Flag for later' })))
    expect(screen.getByText('2 of 5 answered · 1 flagged')).toBeInTheDocument()

    // Autosaved: the progress store has both answers in this attempt.
    expect(Object.keys(progress.getState().finals?.[attemptId]?.answers ?? {})).toHaveLength(2)

    // Navigator jumps back; the saved answer is still selected.
    await act(async () => user.click(screen.getByText('All questions')))
    await act(async () => user.click(screen.getByRole('button', { name: /^Question 1, answered/ })))
    expect(screen.getByRole('heading', { name: /Question 1 of 5/ })).toBeInTheDocument()
    expect(
      screen.getByLabelText(new RegExp(`Alpha choice ${first.id.match(/\d+$/)?.[0]}`)),
    ).toBeChecked()

    // Review and submit lists unanswered and flagged questions.
    await act(async () =>
      user.click(must(screen.getAllByRole('button', { name: 'Review and submit' })[0])),
    )
    const check = screen.getByRole('region', { name: 'Submit your test?' })
    expect(within(check).getByText('Unanswered (3)')).toBeInTheDocument()
    expect(within(check).getByText('Flagged (1)')).toBeInTheDocument()
    await act(async () => user.click(within(check).getByRole('button', { name: 'Submit test' })))

    // Results: score, breakdown and every option explained.
    expect(await screen.findByRole('heading', { name: 'Your result' })).toBeInTheDocument()
    const right = first.question.type === 'multi' ? 0 : 1
    expect(screen.getByText(`${right} of 5`, { exact: false })).toBeInTheDocument()
    expect(screen.getByText('Not passed yet')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'By level' })).toBeInTheDocument()
    expect(screen.getAllByText(/^Why (right|wrong|also)/)).toHaveLength(15)
    expect(await seriousViolations(container)).toEqual([])
    // Missed questions are in the review queue.
    expect(Object.keys(progress.getState().review)).toHaveLength(5 - right)

    // Filter: flagged shows one question.
    await act(async () => user.click(screen.getByLabelText('Flagged')))
    expect(screen.getByText('Showing 1 of 5.')).toBeInTheDocument()

    // A retake draws a new attempt with different questions (13 in the bank).
    const firstIds = progress.getState().finals?.[attemptId]?.questions.map((q) => q.id) ?? []
    await act(async () => user.click(screen.getByRole('button', { name: 'Take a new test' })))
    await waitFor(() => expect(router.state.location.pathname).not.toContain(attemptId))
    const next = router.state.location.pathname.split('/').at(-1) ?? ''
    expect(next).toMatch(/^[a-z0-9-]{8,}$/)
    const nextIds = progress.getState().finals?.[next]?.questions.map((q) => q.id) ?? []
    expect(nextIds.filter((id) => firstIds.includes(id))).toEqual([])
  })

  test('an unknown attempt id says so', async () => {
    await renderAt('/de/final/attempt-unknown')
    expect(await screen.findByRole('heading', { name: 'Attempt not found' })).toBeInTheDocument()
  })
})
