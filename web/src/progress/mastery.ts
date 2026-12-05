// Mastery per lesson and per component, derived from the saved state.
import type { Catalog } from './catalog'
import type { ProgressState } from './state'

export const MASTERY_LEVELS = ['attempted', 'familiar', 'proficient', 'mastered'] as const
export type Mastery = (typeof MASTERY_LEVELS)[number]

/** Share of a lesson's questions that must be right (latest answer) for familiar. */
export const FAMILIAR_SHARE = 0.7

/**
 * - attempted: any question of the lesson answered
 * - familiar: at least 70% of its questions right on the latest answer
 * - proficient: every question right, or every exam question of the component right
 *   (reached once, then kept)
 * - mastered: proficient, then a correct review of one of its questions 3+ days later
 */
export function lessonMastery(
  state: ProgressState,
  lessonId: string,
  catalog: Catalog,
): Mastery | undefined {
  const lesson = state.lessons[lessonId]
  if (lesson?.masteredAt) return 'mastered'
  if (lesson?.proficientAt) return 'proficient'
  const ids = catalog.lessonQuestions(lessonId) ?? []
  const answered = ids.filter((q) => state.questions[q])
  if (answered.length === 0) return undefined
  const correct = ids.filter((q) => state.questions[q]?.correct).length
  return correct / ids.length >= FAMILIAR_SHARE ? 'familiar' : 'attempted'
}

export const MASTERY_LABEL: Record<Mastery, string> = {
  attempted: 'Attempted',
  familiar: 'Familiar',
  proficient: 'Proficient',
  mastered: 'Mastered',
}

/** How far along the ring is for a lesson at each level. */
export const MASTERY_PERCENT: Record<Mastery, number> = {
  attempted: 25,
  familiar: 50,
  proficient: 75,
  mastered: 100,
}

/** Share (0–100) of a component's lessons at proficient or mastered. */
export function componentMastery(
  state: ProgressState,
  componentId: string,
  lessonCount: number,
  catalog: Catalog,
): number {
  if (lessonCount <= 0) return 0
  const done = catalog.lessonsOf(componentId).filter((l) => {
    const m = lessonMastery(state, l, catalog)
    return m === 'proficient' || m === 'mastered'
  }).length
  return Math.round((done / lessonCount) * 100)
}
