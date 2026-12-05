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
