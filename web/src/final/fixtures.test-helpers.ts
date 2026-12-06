// A small final-test bundle for unit tests: 5 questions per attempt from a bank of 13.
import type { Question } from '../content/schema'
import type { FinalBundle, FinalQuestion } from './types'

export function fixtureQuestion(n: number, level: number, multi = false): Question {
  return {
    level,
    type: multi ? 'multi' : 'single',
    prompt: `Fixture case ${n} at level ${level}: which option is right?`,
    hint: `Hint for case ${n}.`,
    options: [
      { text: `Alpha choice ${n}`, correct: true, why: `Why right ${n}.` },
      { text: `Beta choice ${n}`, correct: false, why: `Why wrong ${n}.` },
      multi
        ? { text: `Gamma choice ${n}`, correct: true, why: `Why also right ${n}.` }
        : { text: `Gamma choice ${n}`, correct: false, why: `Why also wrong ${n}.` },
    ],
  }
}

export function fixtureBundle(live = true): FinalBundle {
  const questions: FinalQuestion[] = []
  let n = 0
  for (const level of [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]) {
    n++
    questions.push({
      id: `de6-spark/bank#q${n}`,
      componentId: 'de6-spark',
      level,
      question: fixtureQuestion(n, level, n === 3),
    })
  }
  for (const level of [2, 3, 5]) {
    n++
    questions.push({ id: `de/cross#x${n}`, level, question: fixtureQuestion(n, level) })
  }
  return {
    syllabus: 'de',
    ...(live && {
      blueprint: { questions: 5, levels: [1, 1, 1, 1, 1], cross: 1, passPercent: 60 },
    }),
    questions,
    cases: {},
  }
}
