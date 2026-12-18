// Stable ids for questions, derived from where they sit in the content.
// Reordering steps or questions changes these ids (and orphans saved answers).
import { PREFIX_ALT, SYLLABUS_ALT, type SyllabusId } from './syllabus-ids.ts'

/** Quick check of a Learn step. */
export function quickCheckId(lessonId: string, stepIndex: number): string {
  return `${lessonId}#s${stepIndex}`
}

/** Question in a lesson's Check part. */
export function checkQuestionId(lessonId: string, stepIndex: number, index: number): string {
  return `${lessonId}#s${stepIndex}q${index}`
}

export function examQuestionId(componentId: string, index: number): string {
  return `${componentId}/exam#q${index}`
}

/** Final-test question of a component's bank.yaml. */
export function bankQuestionId(componentId: string, key: string): string {
  return `${componentId}/bank#${key}`
}

/** Final-test question of a syllabus's bank-cross.yaml. */
export function crossQuestionId(syllabus: SyllabusId, key: string): string {
  return `${syllabus}/cross#${key}`
}

/** Every question id of a lesson, in order: quick checks, then the Check part. */
export function lessonQuestionIds(lesson: {
  id: string
  steps: readonly ({ part: string; questions?: readonly unknown[] } & object)[]
}): string[] {
  return lesson.steps.flatMap((step, i) => {
    if (step.part === 'learn') return [quickCheckId(lesson.id, i)]
    if (step.part === 'check')
      return (step.questions ?? []).map((_, j) => checkQuestionId(lesson.id, i, j))
    return []
  })
}

export type ParsedQuestionId =
  | { kind: 'quick'; componentId: string; lessonId: string; step: number }
  | { kind: 'check'; componentId: string; lessonId: string; step: number; index: number }
  | { kind: 'exam'; componentId: string; index: number }
  | { kind: 'bank'; componentId: string; key: string }
  | { kind: 'cross'; syllabus: SyllabusId; key: string }

const LESSON_Q = /^(([a-z0-9-]+)\/\d{2}-[a-z0-9-]+)#s(\d+)(?:q(\d+))?$/
const EXAM_Q = /^([a-z0-9-]+)\/exam#q(\d+)$/
const BANK_Q = new RegExp(`^((?:${PREFIX_ALT})\\d+-[a-z0-9-]+)/bank#([a-z0-9-]+)$`)
const CROSS_Q = new RegExp(`^(${SYLLABUS_ALT})/cross#([a-z0-9-]+)$`)

/** The inverse of the id builders above; undefined for anything else. */
export function parseQuestionId(id: string): ParsedQuestionId | undefined {
  const bank = BANK_Q.exec(id)
  if (bank) return { kind: 'bank', componentId: bank[1] ?? '', key: bank[2] ?? '' }
  const cross = CROSS_Q.exec(id)
  if (cross) return { kind: 'cross', syllabus: cross[1] as SyllabusId, key: cross[2] ?? '' }
  const exam = EXAM_Q.exec(id)
  if (exam) return { kind: 'exam', componentId: exam[1] ?? '', index: Number(exam[2]) }
  const m = LESSON_Q.exec(id)
  if (!m) return undefined
  const [, lessonId = '', componentId = '', step, index] = m
  return index === undefined
    ? { kind: 'quick', componentId, lessonId, step: Number(step) }
    : { kind: 'check', componentId, lessonId, step: Number(step), index: Number(index) }
}
