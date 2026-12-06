import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'

import { sitemapPaths, sitemapXml, syllabusComponentIds } from './vite-plugin-seo.ts'

test('the sitemap covers all 19 components, existing parts and lessons, and no personal pages', () => {
  const ids = syllabusComponentIds(readFileSync('src/content/syllabus.ts', 'utf8'))
  expect(ids).toHaveLength(19)
  expect(ids).toContain('de1-postgres')
  expect(ids).toContain('op8-dataops')
  const paths = sitemapPaths(ids, [
    {
      id: 'de6-spark',
      lessonIds: ['de6-spark/05-data-skew'],
      hasExam: true,
      hasLab: false,
      hasCheatsheet: true,
    },
  ])
  expect(paths).toEqual(
    expect.arrayContaining(['/', '/de', '/ops', '/sources', '/privacy', '/terms']),
  )
  expect(paths).toContain('/c/de6-spark/exam')
  expect(paths).toEqual(expect.arrayContaining(['/de/final', '/ops/final']))
  expect(paths).not.toContain('/c/de6-spark/lab')
  expect(paths).toContain('/l/de6-spark/05-data-skew')
  expect(paths.some((p) => /account|review|silent|callback/.test(p))).toBe(false)
  const xml = sitemapXml(paths)
  expect(xml).toContain('<loc>{{env `PUBLIC_URL`}}/l/de6-spark/05-data-skew</loc>')
  expect(xml.match(/<url>/g)).toHaveLength(paths.length)
})
