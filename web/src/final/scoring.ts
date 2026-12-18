// Pure helpers for taking and scoring a final test.
import type { Question } from '../content/schema'
import { optionOrder } from '../player/shuffle'
import type { FinalAttempt, FinalScore, NewFinal } from '../progress/state'
import { CROSS, drawFinal, fitBlueprint, seededRandom, seenFrom, type BankItem } from './draw'
import type { FinalBundle, FinalQuestion } from './types'
import type { SyllabusId } from '../content/syllabus-ids'

/** The bank as the draw sees it. */
export function bankItems(bundle: FinalBundle): BankItem[] {
  return bundle.questions.map((q) => ({
    id: q.id,
    group: q.componentId ?? CROSS,
    level: q.level,
    ...(q.caseKey && { caseId: q.caseKey }),
  }))
}

/**
 * A new attempt: up to 50 questions (what the bank can fill) drawn fresh (unseen first, given the learner's earlier
 * attempts in this syllabus) and a shuffled option order for each.
 */
export function newAttempt(
  bundle: FinalBundle,
  finals: Readonly<Record<string, FinalAttempt>>,
  id: string,
): NewFinal {
  if (!bundle.blueprint) throw new Error('This final test is not available yet.')
  const random = seededRandom(id)
  const earlier = Object.values(finals).filter((a) => a.syllabus === bundle.syllabus)
  const bank = bankItems(bundle)
  const ids = drawFinal(fitBlueprint(bundle.blueprint, bank), bank, seenFrom(earlier), random)
  const byId = new Map(bundle.questions.map((q) => [q.id, q]))
  return {
    id,
    syllabus: bundle.syllabus,
    questions: ids.map((qid) => ({
      id: qid,
      order: optionOrder(byId.get(qid)?.question.options.length ?? 0, true, random),
    })),
  }
}

export function isCorrect(question: Question, answer: readonly number[] | undefined): boolean {
  if (!answer || answer.length === 0) return false
  const picked = new Set(answer)
  return question.options.every((o, i) => o.correct === picked.has(i))
}

export interface Row {
  key: string
  correct: number
  total: number
}

export interface Breakdown extends FinalScore {
  byComponent: Row[]
  byLevel: Row[]
}

function addTo(rows: Map<string, Row>, key: string, correct: boolean) {
  const row = rows.get(key) ?? { key, correct: 0, total: 0 }
  row.total++
  if (correct) row.correct++
  rows.set(key, row)
}

/**
 * Score an attempt against the bundle. Unanswered questions count as wrong;
 * questions no longer in the bank are left out of the score.
 */
export function scoreAttempt(
  attempt: FinalAttempt,
  bundle: FinalBundle,
  passPercent = bundle.blueprint?.passPercent ?? 70,
): Breakdown {
  const byId = new Map(bundle.questions.map((q) => [q.id, q]))
  const byComponent = new Map<string, Row>()
  const byLevel = new Map<string, Row>()
  const wrong: string[] = []
  let correct = 0
  let total = 0
  for (const { id } of attempt.questions) {
    const q = byId.get(id)
    if (!q) continue
    const right = isCorrect(q.question, attempt.answers[id]?.answer)
    total++
    if (right) correct++
    else wrong.push(id)
    addTo(byComponent, q.componentId ?? CROSS, right)
    addTo(byLevel, String(q.level), right)
  }
  return {
    correct,
    total,
    passed: total > 0 && correct * 100 >= passPercent * total,
    wrong,
    byComponent: [...byComponent.values()],
    byLevel: [...byLevel.values()].sort((a, b) => a.key.localeCompare(b.key)),
  }
}

/** The attempt's questions joined with their content, in test order. */
export function attemptQuestions(
  attempt: FinalAttempt,
  bundle: FinalBundle,
): (FinalQuestion & { order: number[] })[] {
  const byId = new Map(bundle.questions.map((q) => [q.id, q]))
  return attempt.questions.flatMap(({ id, order }) => {
    const q = byId.get(id)
    if (!q) return []
    const n = q.question.options.length
    // An option added or removed since the start: fall back to the written order.
    const valid = order.length === n && order.every((i) => i < n)
    return [{ ...q, order: valid ? order : Array.from({ length: n }, (_, i) => i) }]
  })
}

/** Open (not submitted) attempt of a syllabus, newest first. */
export function openAttempt(
  finals: Readonly<Record<string, FinalAttempt>> | undefined,
  syllabus: SyllabusId,
): [string, FinalAttempt] | undefined {
  return Object.entries(finals ?? {})
    .filter(([, a]) => a.syllabus === syllabus && !a.submittedAt)
    .sort(([, a], [, b]) => b.startedAt.localeCompare(a.startedAt))[0]
}
