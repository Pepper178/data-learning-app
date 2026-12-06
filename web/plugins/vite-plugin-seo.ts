// Emits sitemap.xml at build. URLs start with a Caddy template placeholder for the public
// address ({{env `PUBLIC_URL`}}), filled in when Caddy serves the file: images stay
// domain-agnostic. Personal pages (/account, /review) are left out.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

import { loadContent } from './content-fs.ts'

export const ORIGIN = '{{env `PUBLIC_URL`}}'
const STATIC_PATHS = [
  '/',
  '/de',
  '/ops',
  '/de/final',
  '/ops/final',
  '/sources',
  '/privacy',
  '/terms',
]

/** Component ids from the syllabus fixture (all 19, with or without content yet). */
export function syllabusComponentIds(source: string): string[] {
  return [...source.matchAll(/\bid: '((?:de|op)\d+-[a-z0-9-]+)'/g)].map((m) => m[1] as string)
}

interface ContentSummary {
  id: string
  lessonIds: string[]
  hasExam: boolean
  hasLab: boolean
  hasCheatsheet: boolean
}

export function sitemapPaths(componentIds: string[], content: ContentSummary[]): string[] {
  const paths = [...STATIC_PATHS, ...componentIds.map((id) => `/c/${id}`)]
  for (const c of content) {
    if (c.hasExam) paths.push(`/c/${c.id}/exam`)
    if (c.hasLab) paths.push(`/c/${c.id}/lab`)
    if (c.hasCheatsheet) paths.push(`/c/${c.id}/cheatsheet`)
    paths.push(...c.lessonIds.map((id) => `/l/${id}`))
  }
  return [...new Set(paths)]
}

export function sitemapXml(paths: string[]): string {
  const urls = paths.map((p) => `  <url><loc>${ORIGIN}${p}</loc></url>`).join('\n')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `${urls}\n</urlset>\n`
  )
}

export function seoPlugin(): Plugin {
  return {
    name: 'learning-seo',
    apply: 'build',
    generateBundle() {
      const syllabus = readFileSync(
        fileURLToPath(new URL('../src/content/syllabus.ts', import.meta.url)),
        'utf8',
      )
      const { components } = loadContent()
      const content = components.map((c) => ({
        id: c.component.id,
        lessonIds: c.lessons.map((l) => l.id),
        hasExam: !!c.exam,
        hasLab: !!c.lab,
        hasCheatsheet: !!c.cheatsheet,
      }))
      const xml = sitemapXml(sitemapPaths(syllabusComponentIds(syllabus), content))
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: xml })
    },
  }
}
