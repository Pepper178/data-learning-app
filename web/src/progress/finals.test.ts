import { describe, expect, test } from 'vitest'

import { fixtureBundle } from '../final/fixtures.test-helpers'
import { attemptQuestions, newAttempt, openAttempt, scoreAttempt } from '../final/scoring'
import {
  applyFinalAnswer,
  applyFinalFlag,
  applyFinalStart,
  applyFinalSubmit,
  emptyState,
  MAX_FINALS,
  mergeFinal,
  mergeStates,
  parseState,
  type ProgressState,
} from './state'

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value')
  return value
}

const T0 = new Date('2026-06-01T10:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000)
const bundle = fixtureBundle()

function started(id = 'attempt-0001', state = emptyState()): ProgressState {
  return applyFinalStart(state, newAttempt(bundle, state.finals ?? {}, id), T0)
}

describe('final attempts in the progress state', () => {
  test('a new attempt holds the drawn questions with an option order each', () => {
    const s = started()
    const a = s.finals?.['attempt-0001']
    expect(a?.questions).toHaveLength(5)
    for (const q of a?.questions ?? []) expect([...q.order].sort()).toEqual([0, 1, 2])
    expect(parseState(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })

  test('answers autosave, clear, and only count for questions of the attempt', () => {
    let s = started()
    const q = s.finals?.['attempt-0001']?.questions[0]?.id ?? ''
    s = applyFinalAnswer(s, 'attempt-0001', q, [2, 0], at(1))
    expect(s.finals?.['attempt-0001']?.answers[q]).toEqual({
      answer: [0, 2],
      at: at(1).toISOString(),
    })
    s = applyFinalAnswer(s, 'attempt-0001', q, [], at(2))
    expect(s.finals?.['attempt-0001']?.answers[q]).toBeUndefined()
    const before = s
    expect(applyFinalAnswer(s, 'attempt-0001', 'de6-spark/bank#nope', [0], at(3))).toBe(before)
    expect(applyFinalAnswer(s, 'missing', q, [0], at(3))).toBe(before)
  })

  test('flags toggle', () => {
    let s = started()
    const q = s.finals?.['attempt-0001']?.questions[1]?.id ?? ''
    s = applyFinalFlag(s, 'attempt-0001', q, true, at(1))
    expect(s.finals?.['attempt-0001']?.flags).toEqual([q])
    s = applyFinalFlag(s, 'attempt-0001', q, false, at(2))
    expect(s.finals?.['attempt-0001']?.flags).toEqual([])
  })

  test('submit scores, sends misses to review, and freezes the attempt', () => {
    let s = started()
    const a = s.finals?.['attempt-0001']
    const items = attemptQuestions(must(a), bundle)
    // Answer the first right and the second wrong; leave the rest.
    s = applyFinalAnswer(s, 'attempt-0001', must(items[0]).id, [0], at(1))
    s = applyFinalAnswer(s, 'attempt-0001', must(items[1]).id, [1], at(2))
    const score = scoreAttempt(must(s.finals?.['attempt-0001']), bundle)
    expect(score).toMatchObject({
      correct: must(items[0]).question.type === 'multi' ? 0 : 1,
      total: 5,
    })
    s = applyFinalSubmit(s, 'attempt-0001', score, at(3))
    const done = s.finals?.['attempt-0001']
    expect(done?.submittedAt).toBe(at(3).toISOString())
    expect(done?.passed).toBe(false)
    for (const q of score.wrong) expect(s.review[q]).toEqual({ box: 0, due: expect.any(String) })
    expect(s.days).toHaveLength(1)
    const frozen = s
    expect(applyFinalAnswer(s, 'attempt-0001', must(items[2]).id, [0], at(4))).toBe(frozen)
    expect(applyFinalFlag(s, 'attempt-0001', must(items[2]).id, true, at(4))).toBe(frozen)
    expect(applyFinalSubmit(s, 'attempt-0001', score, at(5))).toBe(frozen)
    expect(openAttempt(s.finals, 'de')).toBeUndefined()
  })

  test('a retake draws unseen questions first', () => {
    const big = fixtureBundle()
    let s = started('attempt-0001')
    s = applyFinalSubmit(
      s,
      'attempt-0001',
      scoreAttempt(must(s.finals?.['attempt-0001']), big),
      at(1),
    )
    const second = newAttempt(big, s.finals ?? {}, 'attempt-0002')
    const first = must(s.finals?.['attempt-0001']).questions.map((q) => q.id)
    // 13 questions, 5 per attempt: the second attempt repeats none of the first.
    expect(second.questions.map((q) => q.id).filter((id) => first.includes(id))).toEqual([])
  })

  test('only MAX_FINALS attempts are kept, submitted ones dropped first', () => {
    let s = emptyState()
    for (let i = 0; i <= MAX_FINALS; i++) {
      const id = `attempt-${String(i).padStart(4, '0')}`
      s = applyFinalStart(s, newAttempt(bundle, {}, id), at(i))
      if (i > 0)
        s = applyFinalSubmit(s, id, { correct: 1, total: 5, passed: false, wrong: [] }, at(i))
    }
    expect(Object.keys(s.finals ?? {})).toHaveLength(MAX_FINALS)
    expect(s.finals?.['attempt-0000']).toBeDefined()
    expect(s.finals?.['attempt-0001']).toBeUndefined()
  })
})

describe('merging attempts (two devices, or an import)', () => {
  const base = must(started().finals?.['attempt-0001'])
  const [q0 = '', q1 = ''] = base.questions.map((q) => q.id)

  test('answers: the later one per question wins; flags from the later copy', () => {
    const a = {
      ...base,
      updatedAt: at(5).toISOString(),
      answers: { [q0]: { answer: [1], at: at(5).toISOString() } },
      flags: [q0],
    }
    const b = {
      ...base,
      updatedAt: at(3).toISOString(),
      answers: {
        [q0]: { answer: [2], at: at(2).toISOString() },
        [q1]: { answer: [0], at: at(3).toISOString() },
      },
      flags: [],
    }
    const m = mergeFinal(a, b)
    expect(m.answers[q0]?.answer).toEqual([1])
    expect(m.answers[q1]?.answer).toEqual([0])
    expect(m.flags).toEqual([q0])
    expect(mergeFinal(b, a)).toEqual(m)
  })

  test('a submitted copy wins whole', () => {
    const open = {
      ...base,
      updatedAt: at(9).toISOString(),
      answers: { [q0]: { answer: [2], at: at(9).toISOString() } },
    }
    const done = {
      ...base,
      submittedAt: at(4).toISOString(),
      updatedAt: at(4).toISOString(),
      correct: 1,
      total: 5,
      passed: false,
    }
    expect(mergeFinal(open, done)).toEqual(done)
  })

  test('mergeStates keeps attempts from both sides; old documents without finals still parse', () => {
    const a = started('attempt-aaaa')
    const b = started('attempt-bbbb')
    expect(Object.keys(mergeStates(a, b).finals ?? {}).sort()).toEqual([
      'attempt-aaaa',
      'attempt-bbbb',
    ])
    const legacy = { ...emptyState() }
    delete legacy.finals
    expect(parseState(legacy)).toEqual(legacy)
    expect(mergeStates(legacy, legacy).finals).toBeUndefined()
  })
})
