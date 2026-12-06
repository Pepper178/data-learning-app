// Writes a content tree for the final-test e2e build: the real content/ plus a fixture
// bank for every DE component, a cross-topic bank with one case study, and final.yaml.
// Fixture questions are placeholders, never shipped: only the e2e build reads them.
//   node e2e/fixtures/final-content.ts <outDir>
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { stringify } from 'yaml'

import { seededRandom, shuffled } from '../../src/final/draw.ts'
import { syllabusComponentIds } from '../../plugins/vite-plugin-seo.ts'

const out = process.argv[2]
if (!out) throw new Error('usage: node e2e/fixtures/final-content.ts <outDir>')
const repo = join(import.meta.dirname, '..', '..', '..')
rmSync(out, { recursive: true, force: true })
cpSync(join(repo, 'content'), out, { recursive: true })

const MIX = [5, 10, 15, 12, 8]
const random = seededRandom('final-e2e')
// syllabus.ts imports a Vite virtual module, so read its component ids as text.
const ids = syllabusComponentIds(
  readFileSync(join(import.meta.dirname, '..', '..', 'src', 'content', 'syllabus.ts'), 'utf8'),
)
const de = ids.filter((id) => id.startsWith('de')).map((id, i) => ({ id, order: i + 1 }))
const PER_COMPONENT = 12
const CROSS = 30
// Exactly three attempts' worth of each level, plus a few extra at random levels.
const deck = MIX.flatMap((n, i) => Array<number>(n * 3).fill(i + 1))
while (deck.length < de.length * PER_COMPONENT + CROSS) deck.push(1 + Math.floor(random() * 5))
const levels = shuffled(deck, random)

let n = 0
function question(key: string, level: number, extra: Record<string, unknown> = {}) {
  n++
  const multi = n % 7 === 0
  return {
    id: key,
    level,
    type: multi ? 'multi' : 'single',
    prompt: `Fixture case ${n} at level ${level}: which option fits this case?`,
    hint: `A fixture hint for case ${n}.`,
    options: [
      { text: `Alpha choice ${n}`, correct: true, why: `Alpha is right for case ${n}.` },
      { text: `Beta choice ${n}`, correct: false, why: `Beta is wrong for case ${n}.` },
      { text: `Gamma choice ${n}`, correct: multi, why: `Gamma explained for case ${n}.` },
    ],
    ...extra,
  }
}

for (const c of de) {
  const dir = join(out, 'de', c.id)
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(dir, 'component.yaml'))) {
    writeFileSync(
      join(dir, 'component.yaml'),
      stringify({
        id: c.id,
        title: `Fixture ${c.id}`,
        order: c.order,
        source: 'fixture',
        summary: `Fixture summary for ${c.id}.`,
        lessons: [],
      }),
    )
  }
  const mine = levels.splice(0, PER_COMPONENT).sort((a, b) => a - b)
  writeFileSync(
    join(dir, 'bank.yaml'),
    stringify({ questions: mine.map((l, i) => question(`f${i + 1}`, l)) }),
  )
}

const cross = levels.splice(0, CROSS).sort((a, b) => a - b)
writeFileSync(
  join(out, 'de', 'bank-cross.yaml'),
  stringify({
    cases: [
      {
        id: 'late-orders',
        title: 'The late orders pipeline',
        body: 'An example nightly pipeline loads `orders` and finishes 2 h late.',
      },
    ],
    // Questions 4–6 of the sorted run form the case: levels never go down within it.
    questions: cross.map((l, i) =>
      question(`x${i + 1}`, l, i >= 3 && i < 6 ? { case: 'late-orders' } : {}),
    ),
  }),
)
writeFileSync(
  join(out, 'de', 'final.yaml'),
  stringify({ questions: 50, levels: MIX, cross: 10, passPercent: 70 }),
)
console.log(`final-content: wrote ${n} fixture questions to ${out}`)
