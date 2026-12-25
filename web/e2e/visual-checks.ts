import type { Locator } from '@playwright/test'

export interface LayoutReport {
  overlaps: string[]
  smallText: string[]
}

/**
 * Inside one figure: pairs of text boxes that overlap, SVG labels that cross the
 * edge of a mark (labels must sit fully inside a mark or clear of it), and text
 * rendered smaller than 13 px. Visually hidden text is skipped.
 */
export function layoutReport(figure: Locator): Promise<LayoutReport> {
  return figure.evaluate(async (root) => {
    // Measure resting places, not tokens on their way (visuals/kit/Scene).
    await Promise.allSettled(root.getAnimations({ subtree: true }).map((a) => a.finished))
    const EPS = 0.5
    type Box = { left: number; right: number; top: number; bottom: number; label: string }
    const hit = (a: Box, b: Box) =>
      a.left < b.right - EPS &&
      b.left < a.right - EPS &&
      a.top < b.bottom - EPS &&
      b.top < a.bottom - EPS
    const inside = (a: Box, b: Box) =>
      a.left >= b.left - EPS &&
      a.right <= b.right + EPS &&
      a.top >= b.top - EPS &&
      a.bottom <= b.bottom + EPS
    const hidden = (el: Element | null) =>
      !!el?.closest('.visually-hidden, [hidden], option, details:not([open]) > :not(summary)') ||
      (el instanceof HTMLElement &&
        el.offsetParent === null &&
        getComputedStyle(el).position !== 'fixed')

    const texts: Box[] = []
    const smallText: string[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim()
      const el = node.parentElement
      if (!text || !el || hidden(el)) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
      if (rects.length === 0) continue
      for (const r of rects)
        texts.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, label: text })

      let px = parseFloat(getComputedStyle(el).fontSize)
      const svg = el.closest('svg')
      if (svg) {
        const vb = svg.viewBox.baseVal
        if (vb.width) px *= svg.getBoundingClientRect().width / vb.width
      }
      if (px < 12.9) smallText.push(`${text} (${px.toFixed(1)} px)`)
    }

    // Text boxes come from glyph runs; line boxes of neighbouring words may touch,
    // so shrink each box vertically by 20 % to compare ink rather than line height.
    const ink = texts.map((b) => {
      const pad = (b.bottom - b.top) * 0.2
      return { ...b, top: b.top + pad, bottom: b.bottom - pad }
    })
    const overlaps: string[] = []
    for (const [i, a] of ink.entries())
      for (const b of ink.slice(i + 1)) {
        if (a.label !== b.label || a.top !== b.top) {
          if (hit(a, b)) overlaps.push(`"${a.label}" overlaps "${b.label}"`)
        }
      }

    const marks: Box[] = [...root.querySelectorAll('svg rect')].map((m) => {
      const r = m.getBoundingClientRect()
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        label: m.getAttribute('class') ?? 'rect',
      }
    })
    for (const t of root.querySelectorAll('svg text')) {
      const r = t.getBoundingClientRect()
      const box = {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        label: t.textContent ?? '',
      }
      const shrunk = { ...box, top: box.top + 2, bottom: box.bottom - 2 }
      for (const m of marks)
        if (hit(shrunk, m) && !inside(shrunk, m))
          overlaps.push(`"${box.label}" crosses mark ${m.label}`)
    }
    return { overlaps, smallText }
  })
}
