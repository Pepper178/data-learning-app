// Renders the Open Graph share images (1200x630 PNG) into web/public/og/.
// Run after changing titles or colours: scripts/og-images.sh (from the repo root).
import { readFileSync } from 'node:fs'
/* global console, document */
import { chromium } from '@playwright/test'

const font = readFileSync('src/assets/fonts/schibsted-grotesk-latin-wght-normal.woff2').toString(
  'base64',
)
const cards = [
  {
    file: 'default',
    kicker: 'Pepper Learn',
    title: 'Learn how data systems work inside',
    sub: 'Data Engineering and DataOps on an open-source stack, one short step at a time.',
  },
  {
    file: 'de',
    kicker: 'Pepper Learn · Data Engineering',
    title: 'Data Engineering',
    sub: 'Storage, modeling, file and table formats, query engines, orchestration and streaming.',
  },
  {
    file: 'ops',
    kicker: 'Pepper Learn · DataOps',
    title: 'DataOps',
    sub: 'Linux, Git, containers, Kubernetes, GitOps, observability, security and data quality.',
  },
]
const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const html = (c) => `<!doctype html><html><head><style>
@font-face { font-family: G; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
html, body { margin: 0; width: 1200px; height: 630px; }
body { box-sizing: border-box; padding: 72px 80px; background: #04140d; color: #eef5f1; font-family: G, sans-serif;
  display: flex; flex-direction: column; justify-content: space-between; }
.kicker { display: flex; align-items: center; gap: 20px; font-size: 34px; font-weight: 600; color: #2fd18f; }
.ring { width: 52px; height: 52px; border-radius: 50%; border: 10px solid #00a86b; box-sizing: border-box; }
h1 { margin: 0; font-size: 92px; line-height: 1.02; font-weight: 800; letter-spacing: -0.02em; max-width: 1000px; }
p { margin: 24px 0 0; font-size: 36px; line-height: 1.3; color: #a7b6ae; max-width: 980px; }
.bar { height: 10px; width: 180px; border-radius: 5px; background: #2fd18f; }
</style></head><body>
<div class="kicker"><div class="ring"></div>${esc(c.kicker)}</div>
<div><h1>${esc(c.title)}</h1><p>${esc(c.sub)}</p></div>
<div class="bar"></div></body></html>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
for (const c of cards) {
  await page.setContent(html(c))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `public/og/${c.file}.png` })
  console.log(`web/public/og/${c.file}.png`)
}
await browser.close()
