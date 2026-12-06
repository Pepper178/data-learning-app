import { describe, expect, test } from 'vitest'

import {
  checkBank,
  CROSS,
  drawFinal,
  DrawError,
  quotas,
  seededRandom,
  seenFrom,
  shuffled,
  type BankItem,
  type Blueprint,
} from './draw'

const BLUEPRINT: Blueprint = { questions: 50, levels: [5, 10, 15, 12, 8], cross: 10 }
const LEVEL_TOTALS = (n: number) => BLUEPRINT.levels.map((l) => l * n)

/**
 * A bank of `perComponent` questions for each component plus `cross` cross-topic
 * ones. Levels are dealt from a shuffled deck whose totals are `attempts` × the
 * blueprint mix, so the bank holds exactly what that many attempts need. Every
 * component and the cross bank get `cases` case studies of 3 questions.
 */
function makeBank(opts: {
  components: number
  perComponent: number | number[]
  cross: number
  cases?: number
  seed?: string
}): BankItem[] {
  const random = seededRandom(opts.seed ?? 'bank')
  const sizes = Array.from({ length: opts.components }, (_, i) =>
    Array.isArray(opts.perComponent) ? (opts.perComponent[i] ?? 0) : opts.perComponent,
  )
  const total = sizes.reduce((a, b) => a + b, 0) + opts.cross
  const attempts = total / BLUEPRINT.questions
  const deck: number[] = []
  LEVEL_TOTALS(Math.floor(attempts)).forEach((n, i) => {
    for (let k = 0; k < n; k++) deck.push(i + 1)
  })
  while (deck.length < total) deck.push(1 + Math.floor(random() * 5))
  const levels = shuffled(deck, random)
  const items: BankItem[] = []
  const groups = [...sizes.map((n, i) => [`c${i + 1}`, n] as const), [CROSS, opts.cross] as const]
  for (const [group, n] of groups) {
    const mine = levels.splice(0, n).sort((a, b) => a - b)
    mine.forEach((level, k) => {
      // Case c takes questions 3+5c to 5+5c of the sorted run: three in a row, from the
      // middle levels, and levels never go down within it.
      const c = Math.floor((k - 3) / 5)
      const inCase = k >= 3 && (k - 3) % 5 < 3 && c < (opts.cases ?? 0)
      items.push({
        id: `${group}/bank#q${k}`,
        group,
        level,
        ...(inCase ? { caseId: `case${c}` } : {}),
      })
    })
  }
  return items
}

function expectBlueprint(ids: string[], bank: readonly BankItem[]) {
  const byId = new Map(bank.map((i) => [i.id, i]))
  const picked = ids.map((id) => byId.get(id) as BankItem)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toHaveLength(BLUEPRINT.questions)
  // Level mix exact, and levels never go down.
  for (let l = 1; l <= 5; l++)
    expect(picked.filter((i) => i.level === l)).toHaveLength(BLUEPRINT.levels[l - 1] as number)
  expect(picked.map((i) => i.level)).toEqual([...picked.map((i) => i.level)].sort())
  // About 10 cross-topic questions; components spread evenly, each within one of its
  // fair share (content guide § 3.5: "about").
  const cross = picked.filter((i) => i.group === CROSS).length
  expect(Math.abs(cross - BLUEPRINT.cross)).toBeLessThanOrEqual(1)
  const counts = new Map<string, number>()
  for (const i of picked) if (i.group !== CROSS) counts.set(i.group, (counts.get(i.group) ?? 0) + 1)
  const groups = new Set(bank.filter((i) => i.group !== CROSS).map((i) => i.group))
  expect(counts.size).toBe(groups.size)
  const fair = (BLUEPRINT.questions - cross) / groups.size
  for (const n of counts.values()) {
    expect(n).toBeGreaterThanOrEqual(Math.floor(fair) - 1)
    expect(n).toBeLessThanOrEqual(Math.ceil(fair) + 1)
  }
  // Case studies whole.
  const cases = new Map<string, BankItem[]>()
  for (const i of bank)
    if (i.caseId)
      cases.set(`${i.group}/${i.caseId}`, [...(cases.get(`${i.group}/${i.caseId}`) ?? []), i])
  const chosen = new Set(ids)
  for (const members of cases.values()) {
    const n = members.filter((m) => chosen.has(m.id)).length
    expect([0, members.length]).toContain(n)
  }
}

describe('drawFinal', () => {
  test('meets the blueprint for many random seeds', () => {
    const bank = makeBank({ components: 11, perComponent: 16, cross: 32, cases: 1 })
    for (let s = 0; s < 200; s++) {
      const ids = drawFinal(BLUEPRINT, bank, new Map(), seededRandom(`seed-${s}`))
      expectBlueprint(ids, bank)
    }
  })

  test('the same seed gives the same draw, another seed a different one', () => {
    const bank = makeBank({ components: 8, perComponent: 20, cross: 30 })
    const a = drawFinal(BLUEPRINT, bank, new Map(), seededRandom('x'))
    expect(drawFinal(BLUEPRINT, bank, new Map(), seededRandom('x'))).toEqual(a)
    expect(drawFinal(BLUEPRINT, bank, new Map(), seededRandom('y'))).not.toEqual(a)
  })

  test.each([
    ['DataOps-like: 8 components × 15 + 30 cross', { components: 8, perComponent: 15, cross: 30 }],
    [
      'DE-like: 11 components (10 × 11 + 10) + 30 cross',
      { components: 11, perComponent: [11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 10], cross: 30 },
    ],
    ['with case studies', { components: 8, perComponent: 15, cross: 30, cases: 1 }],
  ])('three attempts on a 150-question bank share no question: %s', (_, opts) => {
    for (let b = 0; b < 25; b++) {
      const bank = makeBank({ ...opts, seed: `bank-${b}` })
      expect(bank).toHaveLength(150)
      const random = seededRandom(`attempts-${b}`)
      const seen = new Map<string, string>()
      const all: string[] = []
      for (let a = 0; a < 3; a++) {
        const ids = drawFinal(BLUEPRINT, bank, seen, random)
        expectBlueprint(ids, bank)
        all.push(...ids)
        for (const id of ids) seen.set(id, `2026-01-0${a + 1}T00:00:00.000Z`)
      }
      expect(new Set(all).size).toBe(150)
    }
  })

  test('after the bank is used up, the least recently seen come back first', () => {
    const bank = makeBank({ components: 8, perComponent: 15, cross: 30, seed: 'lru' })
    const random = seededRandom('lru')
    const seen = new Map<string, string>()
    const attempts: string[][] = []
    for (let a = 0; a < 4; a++) {
      const ids = drawFinal(BLUEPRINT, bank, seen, random)
      attempts.push(ids)
      for (const id of ids) seen.set(id, `2026-01-0${a + 1}T00:00:00.000Z`)
    }
    const fromFirst = attempts[3]?.filter((id) => attempts[0]?.includes(id)).length ?? 0
    const fromThird = attempts[3]?.filter((id) => attempts[2]?.includes(id)).length ?? 0
    expect(fromFirst).toBeGreaterThan(fromThird)
  })

  test('throws when the bank cannot meet the blueprint at all', () => {
    const bank = makeBank({ components: 4, perComponent: 5, cross: 4 })
    expect(() => drawFinal(BLUEPRINT, bank, new Map(), seededRandom('s'))).toThrow(DrawError)
  })
})

test('quotas spread the rest evenly and give extras where most is left', () => {
  const groups = ['a', 'b', 'c', CROSS]
  const q = quotas(BLUEPRINT, groups, seededRandom('q'), (g) => (g === 'c' ? 9 : 1))
  expect(q.get(CROSS)).toBe(10)
  expect(q.get('c')).toBe(14)
  expect((q.get('a') ?? 0) + (q.get('b') ?? 0) + (q.get('c') ?? 0)).toBe(40)
})

test('seenFrom keeps the latest start per question', () => {
  const seen = seenFrom([
    { startedAt: '2026-01-01T00:00:00Z', questions: [{ id: 'a' }, { id: 'b' }] },
    { startedAt: '2026-02-01T00:00:00Z', questions: [{ id: 'b' }] },
  ])
  expect(seen.get('a')).toBe('2026-01-01T00:00:00Z')
  expect(seen.get('b')).toBe('2026-02-01T00:00:00Z')
})

describe('checkBank', () => {
  test('passes a bank that fills three attempts', () => {
    expect(checkBank(BLUEPRINT, makeBank({ components: 8, perComponent: 15, cross: 30 }))).toEqual({
      ok: true,
      problems: [],
    })
  })

  test('names the components, levels and cross bank that are short', () => {
    const bank = makeBank({ components: 8, perComponent: 15, cross: 30 }).filter(
      (i) => !(i.group === 'c1' && i.id.endsWith('q0')) && i.group !== CROSS,
    )
    const report = checkBank(BLUEPRINT, [...bank, { id: 'x/cross#1', group: CROSS, level: 1 }])
    expect(report.ok).toBe(false)
    expect(report.problems).toContain('c1: 14 bank questions; 3 attempts need about 15')
    expect(report.problems).toContain('cross-topic: 1 questions; 3 attempts need 30')
  })
})
