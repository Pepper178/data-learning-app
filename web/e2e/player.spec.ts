import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'

const LESSON = '/l/de6-spark/05-data-skew'
const STEPS = 11

/** Press Tab until `target` has focus (fails after `max` presses). */
async function tabTo(page: Page, target: Locator, max = 80) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Never reached ${target.toString()} by Tab`)
}

/** Answer one question by keyboard: focus its first option, Space, Enter. */
async function answerByKeyboard(page: Page, question: Locator) {
  const first = question.locator('input').first()
  await tabTo(page, first)
  await page.keyboard.press('Space')
  await page.keyboard.press('Enter')
  await expect(question.locator('.q__result')).not.toBeEmpty()
  // Every option now shows its explanation.
  const options = await question.locator('.opt').count()
  await expect(question.locator('.opt__why')).toHaveCount(options)
}

test('walks the reference lesson end to end by keyboard only', async ({ page }) => {
  await page.goto(LESSON)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Data skew')

  for (let step = 1; step <= STEPS; step++) {
    await expect(page.locator('.player__kind')).toContainText(`step ${step} of ${STEPS}`)
    const main = page.locator('.player__main')
    const questions = main.locator('section.q')
    const count = await questions.count()
    for (let i = 0; i < count; i++) await answerByKeyboard(page, questions.nth(i))

    const next = main.getByRole('button', { name: step === STEPS ? 'Finish lesson' : /^Continue/ })
    await tabTo(page, next)
    await page.keyboard.press('Enter')
    if (step < STEPS) await expect(page.locator('#step-title')).toBeFocused()
  }

  await expect(page).toHaveURL(/\/c\/de6-spark$/)
})

test('Continue works before answering, and the skipped step stays incomplete', async ({ page }) => {
  await page.goto(LESSON)
  await page.getByRole('button', { name: /^Continue/ }).click()
  await expect(page).toHaveURL(/step=2$/)
  const first = page.getByRole('navigation', { name: 'Lesson steps' }).getByRole('link').first()
  await expect(first).not.toHaveClass(/is-done/)
})

test('an empty Check shows the error in the browser too', async ({ page }) => {
  await page.goto(LESSON)
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByRole('alert')).toHaveText('Select an option first.')
})

for (const width of [360, 1280]) {
  for (const step of [1, 2, 8, 10, 11]) {
    test(`step ${step} at ${width}px: no horizontal scroll, no serious axe violations`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(step === 1 ? LESSON : `${LESSON}?step=${step}`)
      await expect(page.locator('.player__kind')).toContainText(`step ${step} of`)
      // Answer the first question so checked-state styles are scanned as well.
      const q = page.locator('section.q').first()
      if (await q.count()) {
        await q.locator('.opt').first().click()
        await q.getByRole('button', { name: 'Check' }).click()
      }

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, 'horizontal scroll').toBeLessThanOrEqual(0)

      const results = await new AxeBuilder({ page }).analyze()
      const serious = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)
      expect(serious).toEqual([])
    })
  }
}

test('dark mode: no serious axe violations on a checked question', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(LESSON)
  await page.locator('.opt').nth(1).click()
  await page.getByRole('button', { name: 'Check' }).click()
  const results = await new AxeBuilder({ page }).analyze()
  expect(
    results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
  ).toEqual([])
})
