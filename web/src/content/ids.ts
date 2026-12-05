// Stable ids for questions, derived from where they sit in the content.
// Reordering steps or questions changes these ids (and orphans saved answers).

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

const LESSON_Q = /^(([a-z0-9-]+)\/\d{2}-[a-z0-9-]+)#s(\d+)(?:q(\d+))?$/
const EXAM_Q = /^([a-z0-9-]+)\/exam#q(\d+)$/

/** The inverse of the id builders above; undefined for anything else. */
export function parseQuestionId(id: string): ParsedQuestionId | undefined {
  const exam = EXAM_Q.exec(id)
  if (exam) return { kind: 'exam', componentId: exam[1] ?? '', index: Number(exam[2]) }
  const m = LESSON_Q.exec(id)
  if (!m) return undefined
  const [, lessonId = '', componentId = '', step, index] = m
  return index === undefined
    ? { kind: 'quick', componentId, lessonId, step: Number(step) }
    : { kind: 'check', componentId, lessonId, step: Number(step), index: Number(index) }
}
