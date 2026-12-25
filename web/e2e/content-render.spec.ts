import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Runs against the dev server: /dev/content renders every component's written content
// (lessons, every question with its hint and explanations, cards, exam, bank, lab,
// cheat sheet) with the app's own components. scripts/content-check rejects the Markdown
// the renderer drops; this test checks what learners actually get, on a phone, in both
// colour schemes, so a rendering problem cannot reach the site unnoticed again.

const WIDTH = 360

async function componentIds(page: Page): Promise<string[]> {
  await page.goto('/dev/content')
  const links = page.getByTestId('content-components').locator('a[data-component]')
  await expect(links.first()).toBeVisible()
  return links.evaluateAll((els) => els.map((el) => el.getAttribute('data-component') ?? ''))
}

/** Text outside code that still looks like Markdown, i.e. was not rendered. */
function rawMarkdown(page: Page): Promise<string[]> {
  return page.getByTestId('content-ready').evaluate((root) => {
    const copy = root.cloneNode(true) as HTMLElement
    copy.querySelectorAll('pre, code, .visually-hidden').forEach((el) => el.remove())
    const patterns: [string, RegExp][] = [
      ['table', /\|\s*:?-{3,}/],
      ['heading', /(^|\n)\s*#{1,6}\s/],
      ['bold marks', /\*\*/],
      ['code fence', /```/],
      ['image', /!\[/],
      ['link syntax', /\]\((https?:|\/)/],
    ]
    const found: string[] = []
    const walker = document.createTreeWalker(copy, NodeFilter.SHOW_ELEMENT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n as HTMLElement
      // Leaf-ish blocks only, so one problem is reported once.
      if (!/^(P|LI|LEGEND|SPAN|LABEL|H[1-6])$/.test(el.tagName)) continue
      if (el.querySelector('p, li')) continue
      const text = el.textContent ?? ''
      for (const [name, re] of patterns)
        if (re.test(text)) found.push(`${name}: ${text.trim().slice(0, 100)}`)
    }
    return [...new Set(found)]
  })
}

/** Elements that stick out past the viewport without a scrolling ancestor to hold them. */
function overflow(page: Page): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = []
    const scrolls = (el: Element | null): boolean => {
      for (let p = el?.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX
        if (o === 'auto' || o === 'scroll' || o === 'hidden') return true
      }
      return false
    }
    for (const el of document.querySelectorAll('main *')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.right <= width + 1) continue
      if (scrolls(el)) continue
      out.push(`<${el.tagName.toLowerCase()}> ${(el.textContent ?? '').trim().slice(0, 80)}`)
    }
    if (document.documentElement.scrollWidth > width + 1)
      out.push(`page is ${document.documentElement.scrollWidth}px wide`)
    return out.slice(0, 10)
  }, WIDTH)
}

// The components on disk, so that each is its own test and they can run side by side.
const CONTENT = fileURLToPath(new URL('../../content/', import.meta.url))
const onDisk = readdirSync(CONTENT, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(`${CONTENT}${d.name}`, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)

test('the content page lists every component on disk', async ({ page }) => {
  expect((await componentIds(page)).sort()).toEqual([...onDisk].sort())
})

for (const id of onDisk) {
  test(`${id}: content renders cleanly at 360 px in light and dark mode`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: WIDTH, height: 800 })
    const problems: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(`/dev/content?c=${id}`)
      await expect(page.getByTestId('content-ready')).toBeVisible({ timeout: 30_000 })
      if (scheme === 'light') {
        for (const p of await rawMarkdown(page)) problems.push(`${id}: raw Markdown, ${p}`)
      }
      for (const p of await overflow(page)) problems.push(`${id} (${scheme}): overflows, ${p}`)
      // landmark-unique is off: this page stacks every lesson, and recap cards of
      // different lessons may share a title. Each real page shows one lesson.
      const axe = await new AxeBuilder({ page })
        .include('main')
        .disableRules(['landmark-unique'])
        .analyze()
      for (const v of axe.violations)
        problems.push(`${id} (${scheme}): axe ${v.id}, ${v.nodes.length} node(s): ${v.help}`)
    }
    expect(problems).toEqual([])
  })
}
