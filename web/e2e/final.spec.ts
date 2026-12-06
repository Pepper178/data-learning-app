// The final test against a build with a fixture bank (162 questions, 11 DE components).
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

interface Attempt {
  questions: { id: string }[]
  answers: Record<string, unknown>
  submittedAt?: string
}

function attempts(page: Page): Promise<Record<string, Attempt>> {
  return page.evaluate(
    () =>
      (JSON.parse(localStorage.getItem('dla.progress') ?? '{}') as { finals?: object }).finals ??
      {},
  ) as Promise<Record<string, Attempt>>
}

async function seriousAxe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
}

const heading = (page: Page, n: number) =>
  page.getByRole('heading', { name: new RegExp(`^Question ${n} of 50`) })

test('start, answer, reload and resume, submit, explanations, retake', async ({ page }) => {
  await page.goto('/de/final')
  await page.getByRole('button', { name: 'Start the test' }).click()
  await expect(heading(page, 1)).toBeVisible()

  for (let i = 1; i <= 3; i++) {
    await page.locator('fieldset.q__fieldset input').first().check()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(heading(page, i + 1)).toBeVisible()
  }
  await expect(page.getByText('3 of 50 answered · 0 flagged')).toBeVisible()

  // Before submitting: no right/wrong mark, score or explanation anywhere.
  await expect(page.locator('.opt--right, .opt--wrong, .opt__why, .final__score')).toHaveCount(0)
  await expect(
    page.getByText(/is right for case|is wrong for case|explained for case/),
  ).toHaveCount(0)

  const [[id, first]] = Object.entries(await attempts(page)) as [[string, Attempt]]
  expect(Object.keys(first.answers)).toHaveLength(3)

  // Reload: same attempt, same question, same 50 questions.
  await page.reload()
  await expect(heading(page, 4)).toBeVisible()
  expect((await attempts(page))[id]?.questions).toEqual(first.questions)
  await page.goto('/de/final')
  await page.getByRole('link', { name: 'Resume your test' }).click()
  await expect(page).toHaveURL(new RegExp(`/de/final/${id}`))
  await expect(page.getByText('3 of 50 answered')).toBeVisible()

  await page.getByRole('button', { name: 'Review and submit' }).first().click()
  await expect(page.getByText('Unanswered (47)')).toBeVisible()
  await page.getByRole('button', { name: 'Submit test' }).click()

  await expect(page.getByRole('heading', { name: 'Your result' })).toBeVisible()
  await expect(page.locator('.final__explained')).toHaveCount(50)
  // Every option of every question (3 each) is explained.
  await expect(page.locator('.final__explained .opt__why')).toHaveCount(150)
  await expect(page.getByRole('table', { name: 'By component' })).toBeVisible()

  // A retake draws different questions (the bank has 162).
  await page.getByRole('button', { name: 'Take a new test' }).click()
  await expect(heading(page, 1)).toBeVisible()
  const all = await attempts(page)
  const next = Object.entries(all).find(([k]) => k !== id)?.[1]
  const seen = new Set(first.questions.map((q) => q.id))
  expect(next?.questions.filter((q) => seen.has(q.id))).toEqual([])
})

for (const theme of ['light', 'dark'] as const) {
  test(`360 px, keyboard and axe (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/de/final')
    await page.getByRole('button', { name: 'Start the test' }).press('Enter')
    await expect(heading(page, 1)).toBeVisible()

    // Keyboard: focus the first option, select with Space, move on with the keyboard.
    await page.locator('fieldset.q__fieldset input').first().focus()
    await page.keyboard.press('Space')
    await expect(page.getByText('1 of 50 answered')).toBeVisible()
    await page.getByRole('button', { name: 'Flag for later' }).press('Enter')
    await expect(page.getByText('1 of 50 answered · 1 flagged')).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).press('Enter')
    await expect(heading(page, 2)).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    await page.getByText('All questions').click()
    expect(await seriousAxe(page)).toEqual([])

    await page.getByRole('button', { name: 'Review and submit' }).first().press('Enter')
    await page.getByRole('button', { name: 'Submit test' }).press('Enter')
    await expect(page.getByRole('heading', { name: 'Your result' })).toBeVisible()
    expect(await seriousAxe(page)).toEqual([])
  })
}
