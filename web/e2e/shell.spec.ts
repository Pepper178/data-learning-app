import { expect, test, type Page } from '@playwright/test'

const PAGES = [
  { path: '/', heading: 'Learn how data systems work inside' },
  { path: '/de', heading: 'Data Engineering' },
  { path: '/ops', heading: 'DataOps' },
  { path: '/c/de1-postgres', heading: 'SQL and PostgreSQL internals' },
  { path: '/dbx', heading: 'Databricks Data Engineer Associate prep' },
  { path: '/c/dbx3-transform', heading: 'Data transformation and modeling' },
  { path: '/c/dbx3-transform/lab', heading: 'Practice' },
  { path: '/l/de6-spark/04-joins?in=dbx3-transform', heading: 'Join strategies' },
  { path: '/does-not-exist', heading: 'Page not found' },
]

const WIDTHS = [360, 720, 1280]

/** Records console errors, page errors and any request that leaves our origin. */
function watch(page: Page, origin: string) {
  const errors: string[] = []
  const foreign: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.protocol !== 'data:' && url.origin !== origin) foreign.push(req.url())
  })
  return { errors, foreign }
}

for (const width of WIDTHS) {
  for (const { path, heading } of PAGES) {
    test(`${path} at ${width}px`, async ({ page, baseURL }) => {
      const seen = watch(page, new URL(baseURL ?? '').origin)
      await page.setViewportSize({ width, height: 800 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, 'horizontal scroll').toBeLessThanOrEqual(0)
      expect(seen.errors, 'console errors').toEqual([])
      expect(seen.foreign, 'requests to other hosts').toEqual([])
    })
  }
}

test('keyboard: skip link first, then reach a component and open it', async ({ page }) => {
  await page.goto('/de')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()

  const first = page.locator('a.path__node[href="/c/de1-postgres"]')
  await expect(first).toHaveAccessibleName(/^SQL and PostgreSQL internals/)
  for (let i = 0; i < 20 && !(await first.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab')
  }
  await expect(first).toBeFocused()
  const outline = await first.evaluate((el) => getComputedStyle(el).outlineStyle)
  expect(outline, 'visible focus ring').not.toBe('none')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/c\/de1-postgres$/)
})

test('dark mode follows the system and the toggle overrides it across reloads', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/de')
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(await bg()).toBe('rgb(4, 20, 13)')

  await page.getByRole('button', { name: 'Dark mode' }).click()
  expect(await bg()).toBe('rgb(237, 242, 239)')
  await page.reload()
  expect(await bg()).toBe('rgb(237, 242, 239)')
})

test('fonts are served from our own origin', async ({ page, baseURL }) => {
  const fonts: string[] = []
  page.on('response', (res) => {
    if (res.request().resourceType() === 'font') fonts.push(res.url())
  })
  await page.goto('/de')
  await page.waitForLoadState('networkidle')
  expect(fonts.length).toBeGreaterThan(0)
  for (const url of fonts) expect(url.startsWith(baseURL ?? '')).toBe(true)
})
