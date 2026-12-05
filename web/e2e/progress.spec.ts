import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const LESSON = '/l/de6-spark/05-data-skew'
const review = (page: Page) => page.getByRole('link', { name: /^Review/ })

/** Answer the quick check on the current step wrongly (tries options until one is wrong). */
async function answerWrong(page: Page) {
  const q = page.locator('section.q').first()
  await expect(q).toBeVisible()
  const options = q.locator('input')
  for (let i = 0; i < (await options.count()); i++) {
    await options.nth(i).check()
    await q.getByRole('button', { name: 'Check' }).click()
    if (await q.locator('.opt--wrong').count()) return
    await q.getByRole('button', { name: 'Try again' }).click()
  }
  throw new Error('no wrong option found')
}

test('a wrong answer comes back for review tomorrow and survives a reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-02T09:00:00'))
  await page.goto(LESSON)
  await answerWrong(page)
  await expect(review(page)).toHaveAccessibleName(/0\s*due/)

  await page.goto('/c/de6-spark')
  await expect(page.getByRole('link', { name: /Data skew\s*, attempted/ })).toBeVisible()

  await page.clock.setFixedTime(new Date('2026-03-03T08:00:00'))
  await page.reload()
  await expect(review(page)).toHaveAccessibleName(/1\s*due/)

  await review(page).click()
  await expect(page.getByText('1 question is due.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Start review' }).click()
  await expect(page.locator('section.q')).toBeVisible()
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual(
    [],
  )
})

test('with localStorage blocked the app still works and shows one notice line', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
    })
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(LESSON)
  await expect(page.getByRole('status').first()).toHaveText(/not letting us save progress/)
  const notice = await page.locator('.notice').boundingBox()
  expect(notice?.height ?? 0).toBeLessThan(60)
  await answerWrong(page)
  await page.getByRole('button', { name: /^Continue/ }).click()
  await expect(page).toHaveURL(/step=2$/)
  expect(errors).toEqual([])
})

test('a corrupted saved value resets cleanly', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('dla.progress', '{"version":1,"questions":{"x":')
      sessionStorage.setItem('seeded', '1')
    }
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/de')
  await expect(page.locator('.notice')).toHaveText(/could not be read, so it was reset/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Data Engineering')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('dla.progress') ?? ''))
  expect(saved).toMatchObject({ version: 1, questions: {} })
  await page.reload()
  await expect(page.locator('.notice')).toHaveCount(0)
  expect(errors).toEqual([])
})

for (const [path, scheme] of [
  ['/review', 'light'],
  ['/review', 'dark'],
  ['/account', 'light'],
  ['/account', 'dark'],
] as const) {
  test(`${path} (${scheme}) at 360px: no sideways scroll, no serious axe issues`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    const axe = await new AxeBuilder({ page }).analyze()
    expect(
      axe.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => v.id),
    ).toEqual([])
  })
}

test('export downloads a JSON file that import accepts', async ({ page }) => {
  await page.goto(LESSON)
  await answerWrong(page)
  await page.goto('/account')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export progress' }).click()
  const file = await (await download).path()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByLabel('Progress file to import').setInputFiles(file)
  await expect(page.getByText(/Progress imported/)).toBeVisible()
  await expect(page.getByText('Questions answered')).toBeVisible()
  await expect(page.locator('.facts dd').first()).toHaveText('1')
})
