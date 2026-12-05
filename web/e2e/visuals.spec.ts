import { expect, test } from '@playwright/test'

const LESSON = '/l/de6-spark/05-data-skew'

test('the reference lesson’s See steps render the real visuals', async ({ page }) => {
  await page.goto(`${LESSON}?step=8`)
  const shuffle = page.getByRole('figure', { name: 'A shuffle, step by step' })
  await expect(shuffle).toBeVisible()
  await expect(shuffle.getByRole('button', { name: 'Play' })).toBeVisible()

  await page.goto(`${LESSON}?step=9`)
  const skew = page.getByRole('figure', { name: 'Skew and the AQE skew join' })
  await expect(skew).toBeVisible()
  await expect(skew.getByRole('slider', { name: 'Rows on the hottest key' })).toBeVisible()
  await expect(page.locator('.visual-placeholder')).toHaveCount(0)
})

test('the visuals gallery is not in the production build', async ({ page }) => {
  await page.goto('/dev/visuals')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/not found/i)
  await expect(page.getByRole('heading', { name: 'Visuals' })).toHaveCount(0)
})
