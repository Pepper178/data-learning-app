import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { answer, C, catalog, EXAM_QS, L1, L1_QS, L2, L2_QS } from './fixtures.test-helpers'
import { componentMastery, lessonMastery } from './mastery'
import { dueQuestionIds } from './review'
import { applyAnswer, emptyState, mergeStates, type ProgressState } from './state'
import { currentStreak } from './stats'

// Unit tests run in Asia/Ho_Chi_Minh (UTC+7, no DST; see vite.config.ts), so
// "tomorrow" and local day boundaries below are deterministic.
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-02T09:00:00+07:00'))
})
afterEach(() => {
  vi.useRealTimers()
})

function play(
  state: ProgressState,
  ...events: [string, boolean, ('lesson' | 'exam' | 'review')?][]
) {
  return events.reduce((s, [q, ok, src]) => applyAnswer(s, answer(q, ok, src), catalog), state)
}

const later = (days: number, hours = 0) =>
  vi.setSystemTime(Date.now() + days * 86_400_000 + hours * 3_600_000)

describe('lesson mastery', () => {
  test('no answers: no level', () => {
    expect(lessonMastery(emptyState(), L1, catalog)).toBeUndefined()
  })

  test('any answer: attempted', () => {
    const s = play(emptyState(), [L1_QS[0], false])
    expect(lessonMastery(s, L1, catalog)).toBe('attempted')
  })

  test('60% right stays attempted; 80% right is familiar', () => {
    const [a, b, c, d, e] = L1_QS
    const s60 = play(emptyState(), [a, true], [b, true], [c, true], [d, false], [e, false])
    expect(lessonMastery(s60, L1, catalog)).toBe('attempted')
    const s80 = play(s60, [d, true])
    expect(lessonMastery(s80, L1, catalog)).toBe('familiar')
  })

  test('familiar uses the latest answer: a later wrong answer drops it', () => {
    const [a, b, c, d] = L1_QS
    const s = play(emptyState(), [a, true], [b, true], [c, true], [d, true])
    expect(lessonMastery(s, L1, catalog)).toBe('familiar')
    expect(lessonMastery(play(s, [a, false]), L1, catalog)).toBe('attempted')
  })

  test('every question right: proficient, and it is kept after a later mistake', () => {
    const s = play(emptyState(), ...L1_QS.map((q) => [q, true] as [string, boolean]))
    expect(lessonMastery(s, L1, catalog)).toBe('proficient')
    expect(s.lessons[L1]?.proficientAt).toBe(new Date().toISOString())
    expect(lessonMastery(play(s, [L1_QS[0], false]), L1, catalog)).toBe('proficient')
  })

  test('every exam question right: all lessons of the component are proficient', () => {
    const s = play(emptyState(), [EXAM_QS[0], true, 'exam'])
    expect(lessonMastery(s, L1, catalog)).toBeUndefined()
    const done = play(s, [EXAM_QS[1], true, 'exam'])
    expect(lessonMastery(done, L1, catalog)).toBe('proficient')
    expect(lessonMastery(done, L2, catalog)).toBe('proficient')
  })

  test('mastered needs a correct review at least 3 days after proficient', () => {
    let s = play(emptyState(), ...L2_QS.map((q) => [q, true] as [string, boolean]))
    // Reaching proficient schedules the lesson's last question for review in 3 days.
    const seed = L2_QS[1]
    expect(s.review[seed]).toEqual({ box: 1, due: '2026-03-04T17:00:00.000Z' })

    later(2)
    s = play(s, [seed, true, 'review'])
    expect(lessonMastery(s, L2, catalog)).toBe('proficient')

    later(1)
    s = play(s, [L2_QS[0], false, 'review'])
    expect(lessonMastery(s, L2, catalog)).toBe('proficient')
    s = play(s, [L2_QS[0], true, 'review'])
    expect(lessonMastery(s, L2, catalog)).toBe('mastered')
    expect(s.lessons[L2]?.masteredAt).toBe(new Date().toISOString())
  })

  test('no mastery seed when a lesson question is already waiting for review', () => {
    const [first, ...rest] = L2_QS
    let s = play(emptyState(), [first, false])
    s = play(s, [first, true], ...rest.map((q) => [q, true] as [string, boolean]))
    expect(lessonMastery(s, L2, catalog)).toBe('proficient')
    expect(Object.keys(s.review)).toEqual([first])
  })

  test('component mastery is the share of lessons at proficient or mastered', () => {
    const s = play(emptyState(), ...L2_QS.map((q) => [q, true] as [string, boolean]))
    expect(componentMastery(s, C, 4, catalog)).toBe(25)
    expect(componentMastery(emptyState(), C, 4, catalog)).toBe(0)
  })
})

describe('review schedule (Leitner boxes 1, 3, 7 days)', () => {
  const q = L1_QS[2]

  test('a wrong answer is due from local midnight tomorrow', () => {
    const s = play(emptyState(), [q, false])
    expect(s.review[q]).toEqual({ box: 0, due: '2026-03-02T17:00:00.000Z' }) // Mar 3, 00:00 +07
    expect(dueQuestionIds(s.review, new Date('2026-03-02T23:59:00+07:00'))).toEqual([])
    expect(dueQuestionIds(s.review, new Date('2026-03-03T00:00:00+07:00'))).toEqual([q])
  })

  test('correct reviews move it up a box, then retire it', () => {
    let s = play(emptyState(), [q, false])
    later(1)
    s = play(s, [q, true, 'review'])
    expect(s.review[q]).toEqual({ box: 1, due: '2026-03-05T17:00:00.000Z' }) // +3 days
    later(3)
    s = play(s, [q, true, 'review'])
    expect(s.review[q]).toEqual({ box: 2, due: '2026-03-12T17:00:00.000Z' }) // +7 days
    later(7)
    s = play(s, [q, true, 'review'])
    expect(s.review[q]).toBeUndefined()
  })

  test('a wrong review resets it to box 0', () => {
    let s = play(emptyState(), [q, false])
    later(1)
    s = play(s, [q, true, 'review'])
    later(3)
    s = play(s, [q, false, 'review'])
    expect(s.review[q]).toEqual({ box: 0, due: '2026-03-06T17:00:00.000Z' })
  })

  test('a wrong answer outside review also resets it; a right one leaves it', () => {
    let s = play(emptyState(), [q, false])
    later(1)
    s = play(s, [q, true, 'review'])
    s = play(s, [q, true])
    expect(s.review[q]?.box).toBe(1)
    s = play(s, [q, false, 'exam'])
    expect(s.review[q]?.box).toBe(0)
  })

  test('due items come oldest first', () => {
    let s = play(emptyState(), [L1_QS[3], false])
    later(1)
    s = play(s, [L1_QS[1], false])
    later(5)
    expect(dueQuestionIds(s.review, new Date())).toEqual([L1_QS[3], L1_QS[1]])
  })
})

describe('XP and streak', () => {
  test('10 XP for a correct first answer, 5 for a correct review, nothing else', () => {
    const [a, b] = L1_QS
    let s = play(emptyState(), [a, true], [a, true])
    expect(s.xp).toBe(10)
    s = play(s, [b, false], [b, true])
    expect(s.xp).toBe(10)
    s = play(s, [b, true, 'review'], [b, false, 'review'])
    expect(s.xp).toBe(15)
  })

  test('streak counts consecutive local days and survives until a day is missed', () => {
    const q = L1_QS[0]
    let s = play(emptyState(), [q, true])
    later(1)
    s = play(s, [q, true])
    expect(currentStreak(s, new Date())).toBe(2)
    later(1) // nothing answered yet today: still alive
    expect(currentStreak(s, new Date())).toBe(2)
    later(1) // a whole day missed
    expect(currentStreak(s, new Date())).toBe(0)
    s = play(s, [q, true])
    expect(currentStreak(s, new Date())).toBe(1)
  })

  test('days follow the local calendar, not UTC', () => {
    vi.setSystemTime(new Date('2026-03-01T23:30:00+07:00')) // 16:30 UTC on Mar 1
    let s = play(emptyState(), [L1_QS[0], true])
    vi.setSystemTime(new Date('2026-03-02T00:30:00+07:00')) // still Mar 1 in UTC
    s = play(s, [L1_QS[1], true])
    expect(s.days).toEqual(['2026-03-01', '2026-03-02'])
    expect(currentStreak(s, new Date())).toBe(2)
  })
})

describe('mergeStates', () => {
  test('keeps the later answer, the earlier first result, and the earliest milestones', () => {
    const q = L1_QS[0]
    const a = play(emptyState(), [q, false])
    later(1)
    const b = play(
      play(emptyState(), [q, true]),
      ...L2_QS.map((x) => [x, true] as [string, boolean]),
    )
    const m = mergeStates(b, a)
    expect(m.questions[q]).toMatchObject({ correct: true, firstCorrect: false })
    expect(m.lessons[L2]?.proficientAt).toBe(b.lessons[L2]?.proficientAt)
    expect(m.days).toEqual(['2026-03-02', '2026-03-03'])
    expect(m.xp).toBe(Math.max(a.xp, b.xp))
    expect(m.review[q]).toEqual(a.review[q])
  })
})
