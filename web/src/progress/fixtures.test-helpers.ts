import { buildCatalog } from './catalog'
import type { AnswerEvent } from './progress'

export const C = 'de9-airflow'
export const L1 = `${C}/01-dags`
export const L2 = `${C}/02-scheduler`
/** Lesson 1: two quick checks (steps 0, 1) and three Check questions (step 3). */
export const L1_QS = [`${L1}#s0`, `${L1}#s1`, `${L1}#s3q0`, `${L1}#s3q1`, `${L1}#s3q2`] as const
export const L2_QS = [`${L2}#s0`, `${L2}#s2q0`] as const
export const EXAM_QS = [`${C}/exam#q0`, `${C}/exam#q1`] as const

export const catalog = buildCatalog([
  {
    id: C,
    lessons: [
      { id: L1, questionIds: L1_QS },
      { id: L2, questionIds: L2_QS },
    ],
    examQuestionIds: EXAM_QS,
  },
])

/** An answer event at the current (fake) time. */
export function answer(
  questionId: string,
  correct: boolean,
  source: AnswerEvent['source'] = 'lesson',
): AnswerEvent {
  return {
    questionId,
    componentId: C,
    ...(source === 'exam' ? {} : { lessonId: questionId.split('#')[0] }),
    source,
    answer: [correct ? 0 : 1],
    correct,
    at: new Date().toISOString(),
  }
}
