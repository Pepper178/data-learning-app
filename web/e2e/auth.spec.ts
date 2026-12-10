// Sign-in against the real stack (Caddy, Keycloak, API, Postgres), started with
// `make dev-up` and a password test user from `make test-user`. Run with
// scripts/e2e-auth.sh, which does both. Skipped unless AUTH_E2E is set.
import { expect, test, type Page } from '@playwright/test'

test.skip(!process.env.AUTH_E2E, 'needs the full stack: scripts/e2e-auth.sh')
// One test user: the deletion test runs last.
test.describe.configure({ mode: 'serial' })

const USER = process.env.E2E_USER ?? 'e2e'
const PASS = process.env.E2E_PASS ?? ''
const LESSON = '/l/de6-spark/05-data-skew'

/** Answer the quick check on the current step (the first option). */
async function answer(page: Page) {
  const q = page.locator('section.q').first()
  await expect(q).toBeVisible()
  await q.locator('input').first().check()
  await q.getByRole('button', { name: 'Check' }).click()
  await expect(q.getByRole('button', { name: /Try again|Continue|Next/ }).first()).toBeVisible()
}

/** Open the app's sign-in dialog and the login popup (Keycloak's form, as the test has no IdP hint). */
async function openLoginPopup(page: Page): Promise<Page> {
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await expect(dialog).toBeVisible()
  const popupOpened = page.waitForEvent('popup')
  await dialog.getByRole('button', { name: 'Continue with GitHub' }).click()
  const popup = await popupOpened
  await popup.waitForURL(/\/auth\/realms\/learn\//)
  return popup
}

async function signIn(page: Page) {
  const popup = await openLoginPopup(page)
  await popup.locator('#username').fill(USER)
  await popup.locator('#password').fill(PASS)
  await popup.locator('#kc-login').click()
  await popup.waitForEvent('close')
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeHidden()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Account' })).toBeVisible()
}

/** "Questions answered" on the account page, once the account's copy has loaded. */
async function answeredOnAccount(page: Page, signedIn: boolean): Promise<string> {
  await page.goto('/account')
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible()
  if (signedIn) await expect(page.getByText('All progress is saved to your account.')).toBeVisible()
  else await expect(page.getByText(/Signing in is optional/)).toBeVisible()
  const fact = page.locator('.facts div', { hasText: 'Questions answered' }).locator('dd')
  return (await fact.textContent()) ?? ''
}

async function waitSaved(page: Page) {
  await page.goto('/account')
  await expect(page.getByText('All progress is saved to your account.')).toBeVisible()
}

test('sign in, answer, sign out, sign in elsewhere: progress is there; import happens once', async ({
  browser,
}) => {
  // Browser A: learn anonymously, then sign in and keep that progress.
  const a = await browser.newContext()
  const pageA = await a.newPage()
  await pageA.goto(LESSON)
  await answer(pageA)
  expect(await answeredOnAccount(pageA, false)).toBe('1')

  await signIn(pageA)
  const offer = pageA.getByRole('region', { name: 'Keep the progress from this browser?' })
  await expect(offer).toBeVisible()
  await offer.getByRole('button', { name: 'Keep it' }).click()
  await expect(offer).toBeHidden()
  await waitSaved(pageA)
  expect(await answeredOnAccount(pageA, true)).toBe('1')

  // Signed in: answer one more, then reload (silent sign-in keeps the session).
  await pageA.goto(`${LESSON}?step=2`)
  await answer(pageA)
  await waitSaved(pageA)
  await pageA.reload()
  await expect(pageA.getByRole('banner').getByRole('link', { name: 'Account' })).toBeVisible()
  await expect(pageA.getByText('All progress is saved to your account.')).toBeVisible()
  expect(await answeredOnAccount(pageA, true)).toBe('2')

  await pageA.getByRole('button', { name: 'Sign out' }).click()
  await expect(pageA.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeEnabled()
  // Signed out, this browser shows its own progress again.
  expect(await answeredOnAccount(pageA, false)).toBe('1')
  await a.close()

  // Browser B: a fresh context sees the account's progress after sign-in.
  const b = await browser.newContext()
  const pageB = await b.newPage()
  await pageB.goto('/account')
  await signIn(pageB)
  await waitSaved(pageB)
  expect(await answeredOnAccount(pageB, true)).toBe('2')
  await pageB.getByRole('button', { name: 'Sign out' }).click()
  await expect(pageB.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeEnabled()

  // B learns anonymously and signs in again: the account already took a browser's
  // progress, so nothing is offered and nothing is merged.
  await pageB.goto(`${LESSON}?step=3`)
  await answer(pageB)
  await signIn(pageB)
  await waitSaved(pageB)
  await expect(
    pageB.getByRole('region', { name: 'Keep the progress from this browser?' }),
  ).toBeHidden()
  expect(await answeredOnAccount(pageB, true)).toBe('2')
  await b.close()
})

test('deleting the account removes the progress and the sign-in', async ({ page }) => {
  await page.goto('/account')
  await signIn(page)
  await waitSaved(page)
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.getByRole('button', { name: 'Yes, delete everything' }).click()

  // Keycloak may ask for the password again (when the last sign-in is not recent), then
  // asks to confirm deleting the sign-in itself.
  await page.waitForURL(/\/auth\/realms\/learn\//)
  const confirm = page.getByRole('button', { name: 'Confirm deletion' })
  const reauth = page.getByText('Please re-authenticate to continue')
  await expect(confirm.or(reauth)).toBeVisible()
  if (await reauth.isVisible()) {
    await page.locator('#password').fill(PASS)
    await page.locator('#kc-login').click()
  }
  await confirm.click()
  await expect(page.getByText('User deleted successfully')).toBeVisible()
  await page.getByRole('link', { name: /Back to Application/ }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Your account was deleted' }),
  ).toBeVisible()
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeEnabled()

  // The Keycloak user is gone: the same credentials no longer sign in.
  const popup = await openLoginPopup(page)
  await popup.locator('#username').fill(USER)
  await popup.locator('#password').fill(PASS)
  await popup.locator('#kc-login').click()
  await expect(popup.getByText(/Invalid username or password/)).toBeVisible()
})
